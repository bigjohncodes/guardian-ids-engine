import cv2
import numpy as np
import mediapipe as mp
import onnxruntime as ort
import os
import logging

logger = logging.getLogger(__name__)


class LivenessProcessor:
    """
    Real-time face liveness analysis using MediaPipe Face Mesh (468 landmarks).
    Reliable detection at any distance for:
    - Face presence and centering
    - Eye blink (EAR — Eye Aspect Ratio)
    - Mouth open (MAR — Mouth Aspect Ratio)
    - Head turn left/right (nose tip vs face center)
    - Head nod (nose tip Y tracking)
    - Anti-spoof (texture + color analysis)
    """

    # MediaPipe Face Mesh landmark indices
    # Left eye: top/bottom pairs for EAR
    LEFT_EYE = [362, 385, 387, 263, 373, 380]
    # Right eye
    RIGHT_EYE = [33, 160, 158, 133, 153, 144]
    # Inner lips for MAR
    UPPER_LIP = [13]
    LOWER_LIP = [14]
    LEFT_LIP = [78]
    RIGHT_LIP = [308]
    LIP_TOP = [82, 13, 312]
    LIP_BOTTOM = [87, 14, 317]
    # Nose tip
    NOSE_TIP = 1
    # Face oval for centering
    FACE_CENTER_TOP = 10
    FACE_CENTER_BOTTOM = 152

    def __init__(self):
        self.mp_face_mesh = mp.solutions.face_mesh
        self.face_mesh = self.mp_face_mesh.FaceMesh(
            static_image_mode=True,
            max_num_faces=1,
            refine_landmarks=True,
            min_detection_confidence=0.3,
            min_tracking_confidence=0.3,
        )
        print("LivenessProcessor: MediaPipe Face Mesh initialized")

        # MiniFASNet anti-spoofing model (detects screens, photos, video replays)
        self.anti_spoof_session = None
        model_path = os.path.join(os.path.dirname(__file__), '..', 'models', 'anti_spoof.onnx')
        if os.path.exists(model_path):
            self.anti_spoof_session = ort.InferenceSession(model_path, providers=['CPUExecutionProvider'])
            print("LivenessProcessor: MiniFASNet anti-spoof model loaded")
        else:
            print(f"LivenessProcessor: Anti-spoof model not found at {model_path}")

        # Spoof tracking
        self.spoof_score_history = []

        # Position tracking
        self.prev_nose_x = None
        self.prev_nose_y = None
        self.nod_direction_changes = 0
        self.last_nod_direction = None
        self.turn_left_detected = False
        self.turn_right_detected = False
        self.turn_left_frames = 0
        self.turn_right_frames = 0
        self.min_nose_ratio = 0.5
        self.max_nose_ratio = 0.5

        # Optical flow for device motion detection
        self.prev_gray = None

        # Flash reflection detection
        self.flash_baseline_hsv = None
        self.flash_baseline_regions = None
        self.flash_frame_count = 0

        # Blink detection
        self.blink_detected = False
        self.eyes_were_closed = False
        self.ear_history = []

    def reset_blink(self):
        self.blink_detected = False
        self.eyes_were_closed = False
        self.ear_history = []

    def reset_tracking(self):
        self.prev_nose_x = None
        self.prev_nose_y = None
        self.nod_direction_changes = 0
        self.last_nod_direction = None
        self.turn_left_detected = False
        self.turn_right_detected = False
        self.turn_left_frames = 0
        self.turn_right_frames = 0
        self.min_nose_ratio = 0.5
        self.max_nose_ratio = 0.5
        self.prev_gray = None
        self.spoof_score_history = []
        self.flash_baseline_hsv = None
        self.flash_baseline_regions = None
        self.flash_frame_count = 0
        self.blink_detected = False
        self.eyes_were_closed = False
        self.ear_history = []

    def reset_nod(self):
        self.prev_nose_y = None
        self.nod_direction_changes = 0
        self.last_nod_direction = None

    def reset_turns(self):
        self.turn_left_detected = False
        self.turn_right_detected = False
        self.turn_left_frames = 0
        self.turn_right_frames = 0
        self.min_nose_ratio = 0.5
        self.max_nose_ratio = 0.5
        self.face_cx_history = []
        self.min_nose_x = 0.5
        self.max_nose_x = 0.5

    def reset_flash(self):
        self.flash_baseline_hsv = None
        # Don't reset baseline_regions — we need it across multiple flash colors
        self.flash_frame_count = 0

    def _get_face_regions(self, img, lm, h, w):
        """Extract forehead, left cheek, right cheek, nose regions from face landmarks."""
        regions = {}
        def crop(cx, cy, size=20):
            x1 = max(0, int(cx * w) - size)
            y1 = max(0, int(cy * h) - size)
            x2 = min(w, int(cx * w) + size)
            y2 = min(h, int(cy * h) + size)
            roi = img[y1:y2, x1:x2]
            return roi if roi.size > 0 else None

        # Forehead (between eyebrows and hairline)
        forehead = lm[10]
        regions['forehead'] = crop(forehead.x, forehead.y, 25)
        # Left cheek
        regions['left_cheek'] = crop(lm[234].x + 0.02, lm[234].y, 20)
        # Right cheek
        regions['right_cheek'] = crop(lm[454].x - 0.02, lm[454].y, 20)
        # Nose bridge (high specular reflection area)
        regions['nose'] = crop(lm[6].x, lm[6].y, 15)
        return regions

    def _region_hsv_stats(self, region_bgr):
        """Compute mean HSV + specular highlight ratio for a face region."""
        if region_bgr is None or region_bgr.size < 10:
            return None
        hsv = cv2.cvtColor(region_bgr, cv2.COLOR_BGR2HSV)
        mean_h = float(np.mean(hsv[:, :, 0]))
        mean_s = float(np.mean(hsv[:, :, 1]))
        mean_v = float(np.mean(hsv[:, :, 2]))
        # Specular highlights: bright + low saturation pixels
        # Lower threshold (200) to work with darker skin tones
        specular_mask = (hsv[:, :, 2] > 200) & (hsv[:, :, 1] < 50)
        specular_ratio = float(np.sum(specular_mask)) / max(specular_mask.size, 1)
        return {'h': mean_h, 's': mean_s, 'v': mean_v, 'specular': specular_ratio}

    def capture_flash_baseline(self, frame_bytes: bytes) -> dict:
        """Capture face color baseline BEFORE flash is shown."""
        img = cv2.imdecode(np.frombuffer(frame_bytes, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            return {"baseline_captured": False}
        h, w = img.shape[:2]
        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        results = self.face_mesh.process(rgb)
        if not results.multi_face_landmarks:
            return {"baseline_captured": False}

        lm = results.multi_face_landmarks[0].landmark
        regions = self._get_face_regions(img, lm, h, w)
        region_stats = {}
        for name, roi in regions.items():
            stats = self._region_hsv_stats(roi)
            if stats:
                region_stats[name] = stats

        if len(region_stats) < 2:
            return {"baseline_captured": False}

        # Store per-region baseline
        self.flash_baseline_regions = region_stats
        # Also store overall face HSV
        face_xs = [lm[i].x for i in range(468)]
        face_ys = [lm[i].y for i in range(468)]
        fx1 = max(0, int(min(face_xs) * w))
        fy1 = max(0, int(min(face_ys) * h))
        fx2 = min(w, int(max(face_xs) * w))
        fy2 = min(h, int(max(face_ys) * h))
        face_roi = img[fy1:fy2, fx1:fx2]
        self.flash_baseline_hsv = self._region_hsv_stats(face_roi)
        return {"baseline_captured": True}

    def analyze_flash_reflection(self, frame_bytes: bytes, color: str) -> dict:
        """
        STRICT specular-highlight-based flash reflection analysis.
        Requires NEW specular highlights on forehead + nose (the most reliable areas).
        Video replays on same device will fail because flat screens don't create specular spots.
        """
        if self.flash_baseline_regions is None:
            return {"flash_detected": False, "error": "no_baseline"}

        img = cv2.imdecode(np.frombuffer(frame_bytes, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            return {"flash_detected": False}
        h, w = img.shape[:2]
        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        results = self.face_mesh.process(rgb)
        if not results.multi_face_landmarks:
            return {"flash_detected": False}

        lm = results.multi_face_landmarks[0].landmark
        regions = self._get_face_regions(img, lm, h, w)

        hue_targets = {'red': 0, 'green': 60, 'blue': 110}
        target_hue = hue_targets.get(color.lower(), 0)

        region_scores = []
        specular_regions = []

        for name, roi in regions.items():
            if roi is None or name not in self.flash_baseline_regions:
                continue
            current = self._region_hsv_stats(roi)
            baseline = self.flash_baseline_regions[name]
            if not current or not baseline:
                continue

            def circular_dist(a, b):
                d = abs(a - b)
                return min(d, 180 - d)

            baseline_dist = circular_dist(baseline['h'], target_hue)
            current_dist = circular_dist(current['h'], target_hue)
            hue_shift = baseline_dist - current_dist
            brightness_delta = current['v'] - baseline['v']
            specular_delta = current['specular'] - baseline['specular']

            # Specular is the PRIMARY signal — must appear on real 3D face
            score = 0.0
            is_specular_strong = False

            if specular_delta > 0.025:
                specular_boost = min(specular_delta / 0.06, 0.65)
                score += specular_boost
                is_specular_strong = True

            # Hue only counts if specular is present
            if is_specular_strong and hue_shift > 3:
                score += min(hue_shift / 12, 0.25)

            # Brightness is a minor tiebreaker (video gets this too)
            if brightness_delta > 8 and is_specular_strong:
                score += min(brightness_delta / 60, 0.15)

            region_scores.append(score)
            if is_specular_strong:
                specular_regions.append(name)

            print(f"  {name}: hue={hue_shift:.1f} bright={brightness_delta:.1f} spec_d={specular_delta:.4f} spec={is_specular_strong} score={score:.2f}", flush=True)

        if not region_scores:
            return {"flash_detected": False, "color_shift_score": 0.0}

        avg_score = sum(region_scores) / len(region_scores)
        passing_regions = sum(1 for s in region_scores if s > 0.25)

        # Dynamic threshold
        base_v = self.flash_baseline_hsv['v'] if self.flash_baseline_hsv else 128
        threshold = 0.38 if base_v > 110 else 0.32

        # MUST have specular in at least one critical region (forehead or nose)
        critical_specular = any(r in specular_regions for r in ['forehead', 'nose'])

        flash_detected = (
            avg_score > threshold and
            passing_regions >= 2 and
            critical_specular
        )
        self.flash_frame_count += 1

        print(f"FLASH: color={color} avg={avg_score:.3f} passing={passing_regions}/{len(region_scores)} "
              f"specular={specular_regions} critical={critical_specular} detected={flash_detected}", flush=True)

        return {
            "flash_detected": flash_detected,
            "color_shift_score": round(avg_score, 3),
            "passing_regions": passing_regions,
            "total_regions": len(region_scores),
            "specular_regions": specular_regions,
        }

    @staticmethod
    def _dist(a, b):
        return np.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2)

    def _eye_aspect_ratio(self, lm):
        """EAR using 6 landmarks per eye. Lower = more closed."""
        def ear_single(indices):
            p = [(lm[i].x, lm[i].y) for i in indices]
            v1 = self._dist(p[1], p[5])
            v2 = self._dist(p[2], p[4])
            h = self._dist(p[0], p[3])
            if h == 0:
                return 0.3
            return (v1 + v2) / (2.0 * h)

        left = ear_single(self.LEFT_EYE)
        right = ear_single(self.RIGHT_EYE)
        return (left + right) / 2.0

    def _mouth_aspect_ratio(self, lm):
        """MAR using inner lip landmarks."""
        top = np.mean([(lm[i].x, lm[i].y) for i in self.LIP_TOP], axis=0)
        bottom = np.mean([(lm[i].x, lm[i].y) for i in self.LIP_BOTTOM], axis=0)
        left = (lm[self.LEFT_LIP[0]].x, lm[self.LEFT_LIP[0]].y)
        right = (lm[self.RIGHT_LIP[0]].x, lm[self.RIGHT_LIP[0]].y)
        v = self._dist(top, bottom)
        h = self._dist(left, right)
        if h == 0:
            return 0.0
        return v / h

    def _detect_spoof(self, face_color_roi, face_gray_roi):
        """
        Anti-spoofing using MiniFASNet ONNX model.
        Detects screens, printed photos, and video replays via Fourier spectrum analysis.
        Falls back to basic texture checks if model unavailable.
        """
        if face_color_roi.size < 100:
            return False, 0.0

        # MiniFASNet model-based detection
        if self.anti_spoof_session is not None:
            try:
                # Preprocess: resize to 80x80, normalize to [0,1], CHW format
                face_resized = cv2.resize(face_color_roi, (80, 80))
                face_rgb = cv2.cvtColor(face_resized, cv2.COLOR_BGR2RGB)
                face_norm = face_rgb.astype(np.float32) / 255.0
                face_chw = np.transpose(face_norm, (2, 0, 1))  # HWC -> CHW
                face_batch = np.expand_dims(face_chw, axis=0)   # Add batch dim

                # Run inference — output shape is [1, 3]: [spoof_type1, spoof_type2, real]
                input_name = self.anti_spoof_session.get_inputs()[0].name
                output = self.anti_spoof_session.run(None, {input_name: face_batch})
                scores = output[0][0]  # 3 classes

                # Softmax
                exp_scores = np.exp(scores - np.max(scores))
                probs = exp_scores / exp_scores.sum()
                real_prob = float(probs[2])     # index 2 = real face
                spoof_prob = 1.0 - real_prob    # everything else = spoof

                print(f"ANTISPOOF: real={real_prob:.3f} spoof={spoof_prob:.3f} raw={scores}", flush=True)

                # Track spoof scores over recent frames for stability
                self.spoof_score_history.append(spoof_prob)
                if len(self.spoof_score_history) > 10:
                    self.spoof_score_history.pop(0)

                # Average over recent frames
                avg_spoof = sum(self.spoof_score_history) / len(self.spoof_score_history)
                is_spoof = avg_spoof > 0.5  # > 50% average = spoof
                return is_spoof, round(avg_spoof, 3)
            except Exception as e:
                print(f"Anti-spoof model error: {e}", flush=True)

        # Fallback: basic texture analysis
        signals = 0
        lap_var = cv2.Laplacian(face_gray_roi, cv2.CV_64F).var()
        if lap_var > 1500 or lap_var < 2:
            signals += 1
        ycrcb = cv2.cvtColor(face_color_roi, cv2.COLOR_BGR2YCrCb)
        cr_range = float(np.max(ycrcb[:, :, 1])) - float(np.min(ycrcb[:, :, 1]))
        cb_range = float(np.max(ycrcb[:, :, 2])) - float(np.min(ycrcb[:, :, 2]))
        if cr_range < 20 and cb_range < 20:
            signals += 1
        is_spoof = signals >= 2
        return is_spoof, round(signals / 2.0, 2)

    def analyze_frame(self, frame_bytes: bytes, current_stage: str = "") -> dict:
        img = cv2.imdecode(np.frombuffer(frame_bytes, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            return {"face_detected": False}

        h, w = img.shape[:2]
        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        results = self.face_mesh.process(rgb)

        if not results.multi_face_landmarks:
            return {"face_detected": False, "blink_detected": self.blink_detected}

        lm = results.multi_face_landmarks[0].landmark

        # Face center (nose tip normalized)
        nose = lm[self.NOSE_TIP]
        face_cx = nose.x
        face_cy = nose.y
        is_centered = 0.25 < face_cx < 0.75 and 0.15 < face_cy < 0.75

        # EAR (Eye Aspect Ratio)
        ear = self._eye_aspect_ratio(lm)
        eyes_open = ear > 0.15

        # MAR (Mouth Aspect Ratio)
        mar = self._mouth_aspect_ratio(lm)
        mouth_open = mar > 0.3

        # ── Blink detection (relative drop from running baseline) ──
        if current_stage == "BLINK":
            self.ear_history.append(ear)
            # Compute baseline from recent open-eye frames
            if len(self.ear_history) >= 5:
                baseline = sorted(self.ear_history[-15:], reverse=True)
                baseline_ear = sum(baseline[:5]) / 5  # avg of top-5 recent
                drop_ratio = ear / max(baseline_ear, 0.01)
                print(f"BLINK: ear={ear:.4f} base={baseline_ear:.4f} drop={drop_ratio:.2f} closed={self.eyes_were_closed} detected={self.blink_detected}", flush=True)
                if drop_ratio < 0.70:  # EAR dropped 30%+ from baseline
                    self.eyes_were_closed = True
                elif self.eyes_were_closed and drop_ratio > 0.85:
                    self.blink_detected = True
            else:
                print(f"BLINK: ear={ear:.4f} warming up ({len(self.ear_history)}/5)", flush=True)

        # Debug: if current_stage == "MOUTH_OPEN": print(f"MOUTH: mar={mar:.4f}", flush=True)

        # ── Face-relative measurements ──
        left_ear_lm = lm[234]   # left face edge
        right_ear_lm = lm[454]  # right face edge
        face_top = lm[10]       # forehead
        face_left = left_ear_lm.x
        face_right = right_ear_lm.x
        face_width = max(face_right - face_left, 0.01)
        face_height = max(lm[152].y - face_top.y, 0.01)

        # Nose position relative to face bbox
        nose_ratio_x = (face_cx - face_left) / face_width
        nose_ratio_y = (face_cy - face_top.y) / face_height

        # ── Optical Flow: Device Motion Detection ──
        # Real head turn: face region moves differently from background.
        # Device shake: entire frame (face + background) moves uniformly.
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        is_device_motion = False

        if self.prev_gray is not None and self.prev_gray.shape == gray.shape:
            flow = cv2.calcOpticalFlowFarneback(
                self.prev_gray, gray, None,
                pyr_scale=0.5, levels=3, winsize=15,
                iterations=3, poly_n=5, poly_sigma=1.2, flags=0
            )
            flow_mag = np.sqrt(flow[..., 0]**2 + flow[..., 1]**2)

            # Face bounding box in pixels
            face_xs = [lm[i].x for i in range(468)]
            face_ys = [lm[i].y for i in range(468)]
            fx1 = max(0, int(min(face_xs) * w))
            fy1 = max(0, int(min(face_ys) * h))
            fx2 = min(w, int(max(face_xs) * w))
            fy2 = min(h, int(max(face_ys) * h))

            # Average flow in face region
            face_flow = flow_mag[fy1:fy2, fx1:fx2]
            face_flow_avg = float(np.mean(face_flow)) if face_flow.size > 0 else 0

            # Average flow in background (outside face + margin)
            bg_mask = np.ones(flow_mag.shape, dtype=bool)
            m = 20
            bg_mask[max(0, fy1-m):min(h, fy2+m), max(0, fx1-m):min(w, fx2+m)] = False
            bg_flow = flow_mag[bg_mask]
            bg_flow_avg = float(np.mean(bg_flow)) if bg_flow.size > 0 else 0

            # Device shake: background moves AND face moves similarly
            # Lower threshold for compressed JPEG frames from WebSocket
            print(f"FLOW: face={face_flow_avg:.2f} bg={bg_flow_avg:.2f}", flush=True)
            if bg_flow_avg > 0.8:
                flow_diff_ratio = abs(face_flow_avg - bg_flow_avg) / max(bg_flow_avg, 0.1)
                if flow_diff_ratio < 0.5:
                    is_device_motion = True

        self.prev_gray = gray

        # ── Turn tracking (disabled during device motion) ──
        if not is_device_motion:
            if nose_ratio_x < 0.40:
                self.turn_left_frames += 1
            else:
                self.turn_left_frames = max(0, self.turn_left_frames - 1)
            if nose_ratio_x > 0.60:
                self.turn_right_frames += 1
            else:
                self.turn_right_frames = max(0, self.turn_right_frames - 1)
        else:
            self.turn_left_frames = max(0, self.turn_left_frames - 2)
            self.turn_right_frames = max(0, self.turn_right_frames - 2)

        if self.turn_left_frames >= 4:
            self.turn_left_detected = True
        if self.turn_right_frames >= 4:
            self.turn_right_detected = True

        # ── Nod tracking (disabled during device motion) ──
        nod_detected = False
        if self.prev_nose_y is not None and not is_device_motion:
            dy = nose_ratio_y - self.prev_nose_y
            if abs(dy) > 0.03:
                direction = "down" if dy > 0 else "up"
                if self.last_nod_direction and direction != self.last_nod_direction:
                    self.nod_direction_changes += 1
                self.last_nod_direction = direction
            if self.nod_direction_changes >= 2:
                nod_detected = True
        self.prev_nose_y = nose_ratio_y
        self.prev_nose_x = nose_ratio_x

        # ── Anti-spoof ──
        # Get face bounding box from landmarks
        xs = [lm[i].x for i in range(468)]
        ys = [lm[i].y for i in range(468)]
        x1 = max(0, int(min(xs) * w) - 10)
        y1 = max(0, int(min(ys) * h) - 10)
        x2 = min(w, int(max(xs) * w) + 10)
        y2 = min(h, int(max(ys) * h) + 10)
        face_color = img[y1:y2, x1:x2]
        face_gray = cv2.cvtColor(face_color, cv2.COLOR_BGR2GRAY) if face_color.size > 0 else np.array([])
        is_spoof, spoof_conf = self._detect_spoof(face_color, face_gray) if face_gray.size > 100 else (False, 0.0)

        return {
            "face_detected": True,
            "is_centered": is_centered,
            "face_cx": round(face_cx, 3),
            "face_cy": round(face_cy, 3),
            "eyes_open": eyes_open,
            "ear": round(ear, 3),
            "turned_left": self.turn_left_detected,
            "turned_right": self.turn_right_detected,
            "nod_detected": nod_detected,
            "nod_changes": self.nod_direction_changes,
            "mouth_open": mouth_open,
            "mar": round(mar, 3),
            "blink_detected": self.blink_detected,
            "is_spoof": is_spoof,
            "spoof_confidence": spoof_conf,
            "is_device_motion": is_device_motion,
        }
