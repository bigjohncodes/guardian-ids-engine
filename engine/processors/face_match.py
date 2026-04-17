import cv2
import numpy as np
import io
import base64
from typing import Optional
from PIL import Image

class FaceMatchProcessor:
    """
    Production Biometric Engine: InsightFace ArcFace 512-d embeddings.
    Falls back to HOG+color descriptors if InsightFace fails to load.
    """
    def __init__(self):
        self.face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
        self.insight_app = None
        self._use_insightface = False

        try:
            from insightface.app import FaceAnalysis
            import os
            model_root = os.path.expanduser('~/.insightface')
            self.insight_app = FaceAnalysis(
                name='buffalo_l',
                root=model_root,
                providers=['CPUExecutionProvider'],
            )
            self.insight_app.prepare(ctx_id=0, det_size=(640, 640))
            self._use_insightface = True
            print("FaceMatchProcessor: InsightFace ArcFace loaded (production mode)", flush=True)
        except Exception as e:
            print(f"FaceMatchProcessor: InsightFace unavailable ({e}), using fallback", flush=True)

    def extract_face_from_id(self, image_bytes: bytes) -> Optional[dict]:
        """
        Detects and crops the face from an ID card image.
        Returns { face_bytes, face_base64, bbox } or None if no face found.
        """
        img = cv2.imdecode(np.frombuffer(image_bytes, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            return None

        # Try InsightFace first for better detection
        if self._use_insightface:
            faces = self.insight_app.get(img)
            if faces:
                face = faces[0]
                bbox = face.bbox.astype(int)
                x1, y1, x2, y2 = bbox
                # Add padding
                w, h = x2 - x1, y2 - y1
                pad_x, pad_y = int(w * 0.2), int(h * 0.2)
                x1 = max(0, x1 - pad_x)
                y1 = max(0, y1 - pad_y)
                x2 = min(img.shape[1], x2 + pad_x)
                y2 = min(img.shape[0], y2 + pad_y)
                face_crop = img[y1:y2, x1:x2]
                _, buf = cv2.imencode('.jpg', face_crop, [cv2.IMWRITE_JPEG_QUALITY, 90])
                face_bytes = buf.tobytes()
                face_b64 = base64.b64encode(face_bytes).decode('utf-8')
                return {
                    "face_bytes": face_bytes,
                    "face_base64": f"data:image/jpeg;base64,{face_b64}",
                    "bbox": {"x": int(bbox[0]), "y": int(bbox[1]), "w": int(bbox[2] - bbox[0]), "h": int(bbox[3] - bbox[1])}
                }

        # Fallback to Haar cascade
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        faces = self.face_cascade.detectMultiScale(gray, 1.05, 3, minSize=(30, 30))
        if len(faces) == 0:
            return None
        (x, y, w, h) = faces[0]
        pad_x = int(w * 0.2)
        pad_y = int(h * 0.2)
        x1 = max(0, x - pad_x)
        y1 = max(0, y - pad_y)
        x2 = min(img.shape[1], x + w + pad_x)
        y2 = min(img.shape[0], y + h + pad_y)
        face_crop = img[y1:y2, x1:x2]
        _, buf = cv2.imencode('.jpg', face_crop, [cv2.IMWRITE_JPEG_QUALITY, 90])
        face_bytes = buf.tobytes()
        face_b64 = base64.b64encode(face_bytes).decode('utf-8')
        return {
            "face_bytes": face_bytes,
            "face_base64": f"data:image/jpeg;base64,{face_b64}",
            "bbox": {"x": int(x), "y": int(y), "w": int(w), "h": int(h)}
        }

    def _get_embedding_insightface(self, image_np: np.ndarray) -> Optional[np.ndarray]:
        """Get 512-d ArcFace embedding via InsightFace."""
        faces = self.insight_app.get(image_np)
        if not faces:
            return None
        return faces[0].normed_embedding

    def _get_embedding_fallback(self, image_np: np.ndarray) -> Optional[np.ndarray]:
        """Fallback: HOG + color descriptor when InsightFace is unavailable."""
        gray = cv2.cvtColor(image_np, cv2.COLOR_BGR2GRAY)
        faces = self.face_cascade.detectMultiScale(gray, 1.05, 3, minSize=(30, 30))
        if len(faces) == 0:
            return None
        (x, y, w, h) = faces[0]
        pad = int(max(w, h) * 0.15)
        x1, y1 = max(0, x - pad), max(0, y - pad)
        x2, y2 = min(image_np.shape[1], x + w + pad), min(image_np.shape[0], y + h + pad)
        face = cv2.resize(image_np[y1:y2, x1:x2], (128, 128))

        gray_face = cv2.equalizeHist(cv2.cvtColor(face, cv2.COLOR_BGR2GRAY))
        gx = cv2.Sobel(gray_face, cv2.CV_64F, 1, 0, ksize=3)
        gy = cv2.Sobel(gray_face, cv2.CV_64F, 0, 1, ksize=3)
        magnitude = np.sqrt(gx**2 + gy**2)
        angle = np.arctan2(gy, gx) * 180 / np.pi + 180

        descriptors = []
        for row in range(0, 128, 32):
            for col in range(0, 128, 32):
                cell_mag = magnitude[row:row+32, col:col+32]
                cell_ang = angle[row:row+32, col:col+32]
                hist, _ = np.histogram(cell_ang, bins=12, range=(0, 360), weights=cell_mag)
                if hist.sum() > 0: hist = hist / hist.sum()
                descriptors.append(hist)

        ycrcb = cv2.cvtColor(face, cv2.COLOR_BGR2YCrCb)
        for ch in [1, 2]:
            h = cv2.calcHist([ycrcb], [ch], None, [16], [0, 256]).flatten()
            if h.sum() > 0: h = h / h.sum()
            descriptors.append(h)
        return np.concatenate(descriptors)

    def match_selfie_to_id(self, id_bytes: bytes, selfie_bytes: bytes) -> dict:
        """
        Compares facial features between the provided ID document and the selfie.
        Uses InsightFace ArcFace 512-d embeddings (production) or HOG fallback.
        Returns: {is_match: bool, score: float}
        """
        id_img = cv2.imdecode(np.frombuffer(id_bytes, np.uint8), cv2.IMREAD_COLOR)
        sf_img = cv2.imdecode(np.frombuffer(selfie_bytes, np.uint8), cv2.IMREAD_COLOR)

        if self._use_insightface:
            id_emb = self._get_embedding_insightface(id_img)
            sf_emb = self._get_embedding_insightface(sf_img)
            threshold = 0.4  # ArcFace cosine similarity threshold
            engine = "InsightFace ArcFace"
        else:
            id_emb = self._get_embedding_fallback(id_img)
            sf_emb = self._get_embedding_fallback(sf_img)
            threshold = 0.45
            engine = "HOG Fallback"

        if id_emb is None or sf_emb is None:
            return {
                "is_match": False,
                "score": 0.0,
                "error": "FACE_NOT_DETECTED",
                "faces_found": (1 if id_emb is not None else 0) + (1 if sf_emb is not None else 0)
            }

        # Cosine similarity
        dot = np.dot(id_emb, sf_emb)
        norm = np.linalg.norm(id_emb) * np.linalg.norm(sf_emb)
        score = max(0, float(dot / max(norm, 1e-8)))

        is_match = score > threshold

        return {
            "is_match": bool(is_match),
            "score": round(score, 4),
            "engine": engine,
            "platform": "GuardianIds Biometric Core 1.0"
        }
