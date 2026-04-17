import easyocr
import numpy as np
import cv2
import io
from PIL import Image
import re

class DocOCRProcessor:
    """
    Document Intelligence Engine: extracts text from IDs and validates MRZ.
    Using EasyOCR for better ARM64/Apple Silicon compatibility.
    """
    def __init__(self, use_gpu: bool = False, lang: str = 'en'):
        # EasyOCR will download models on first run if not found
        self.reader = easyocr.Reader([lang], gpu=use_gpu)

    def _load_image(self, image_bytes: bytes) -> np.ndarray:
        image = Image.open(io.BytesIO(image_bytes))
        return np.array(image.convert('RGB')) # EasyOCR prefers RGB

    def extract_text(self, image_bytes: bytes) -> dict:
        """
        Parses an ID document for all text fields.
        """
        img = self._load_image(image_bytes)
        
        # EasyOCR returns: [([bbox], text, confidence), ...]
        result = self.reader.readtext(img)
        
        extracted_data = []
        for line in result:
            extracted_data.append({
                "text": line[1],
                "confidence": round(float(line[2]), 4)
            })
        
        full_text = " ".join([d["text"] for d in extracted_data])
        
        # Simple MRZ pattern (Passport Bottom Lines)
        # e.g.: P<GBRHAMILTON<<JAMES<<<<<<<<<<<<<<<<<<<<<<
        mrz_match = re.search(r"P<[A-Z0-9<]{39,}", full_text)
        
        return {
            "all_fields": extracted_data,
            "raw_text": full_text,
            "mrz_found": bool(mrz_match),
            "mrz_raw": mrz_match.group(0) if mrz_match else None,
            "engine": "EASY_OCR_CORE"
        }

    @staticmethod
    def parse_common_fields(text_data: list) -> dict:
        """
        Simplified heuristic: looking for DO-B, Expiry, and ID Name.
        """
        parsed = {"dob": None, "expiry": None, "id_num": None}
        for item in text_data:
            text = item["text"].upper()
            if re.search(r"\d{2}[-/.]\d{2}[-/.]\d{4}", text):
                if "EXP" in text or "VALID" in text:
                    parsed["expiry"] = text
                else:
                    parsed["dob"] = text
        return parsed
