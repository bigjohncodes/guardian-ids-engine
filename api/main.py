from fastapi import FastAPI, Depends, UploadFile, File, HTTPException, Body, WebSocket, WebSocketDisconnect, Query
from fastapi.middleware.cors import CORSMiddleware
from redis import Redis
import cv2
import numpy as np
import os
import io
import uuid
import json
import base64
import asyncio
import time
import random

from .auth import get_api_key, ALLOWED_API_KEYS
from .middleware.rate_limit import RateLimitMiddleware

# Core Engine Imports
from engine.processors.face_match import FaceMatchProcessor
from engine.processors.doc_ocr import DocOCRProcessor
from engine.processors.liveness import LivenessProcessor
from engine.billing.meter import BillingMeter
from engine.billing.ledger import LedgerManager
from engine.storage.local import LocalStorage
from engine.forensics.ela import ELAProcessor
from engine.forensics.duplicates import DuplicateProcessor
from engine.billing.otp_service import OTPService

app = FastAPI(
    title="GuardianIds Engine",
    description="Privacy-First Identity Verification Infrastructure",
    version="1.0.0"
)

# Initialize Core Services
redis_url = os.getenv("REDIS_URL", "redis://localhost:6379/0")
redis_client = Redis.from_url(redis_url, decode_responses=True)

# Processors
face_engine = FaceMatchProcessor()
ocr_engine = DocOCRProcessor()
ela_engine = ELAProcessor()
dup_engine = DuplicateProcessor(redis_client)
otp_service = OTPService(redis_client)
billing_meter = BillingMeter(redis_client)
ledger_manager = LedgerManager(redis_client)
storage_bridge = LocalStorage()
liveness_engine = LivenessProcessor()

# CORS — allow dashboard and SDK origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Rate Limit
app.add_middleware(RateLimitMiddleware, redis_client=redis_client, rate_limit=100)

@app.get("/health")
async def health(): return {"status": "healthy"}

@app.get("/analytics/usage", dependencies=[Depends(get_api_key)])
async def get_analytics():
    success = int(redis_client.get("analytics:total_success") or 0)
    fail_reasons = {}
    for key in redis_client.scan_iter("analytics:fail:*"):
        reason = key.split(":")[-1]
        fail_reasons[reason] = int(redis_client.get(key) or 0)
        
    return {
        "success_count": success,
        "failure_breakdown": fail_reasons,
        "total_attempts": success + sum(fail_reasons.values())
    }

@app.post("/verify", dependencies=[Depends(get_api_key)])
async def verify_identity(
    id_card: UploadFile = File(...),
    selfie: UploadFile = File(...),
    session_id: str = None
):
    if not session_id:
        session_id = str(uuid.uuid4())
    
    api_key = "dev_client"
    
    billing_config = billing_meter.get_org_config(api_key)
    is_test = not billing_config["is_live"]
    
    if is_test and billing_config["test_credits"] <= 0:
        raise HTTPException(status_code=402, detail="TEST_CREDITS_EXHAUSTED: Upgrade to live to continue.")

    # 1. In-Memory Read
    id_bytes = await id_card.read()
    selfie_bytes = await selfie.read()

    # 2. Execution
    ela_result = {"is_tampered": False}
    if not is_test:
        ela_result = ela_engine.analyze(id_bytes)
    
    match_result = face_engine.match_selfie_to_id(id_bytes, selfie_bytes)
    ocr_result = ocr_engine.extract_text(id_bytes)

    # 3. Anomaly / Failure Logic
    failure_reason = None
    if ela_result.get("is_tampered"): failure_reason = "TAMPER_DETECTED"
    elif not match_result.get("is_match"): failure_reason = "BIometric_MISMATCH"
    elif not ocr_result.get("mrz_found"): failure_reason = "OCR_MISMATCH"

    is_success = (match_result.get("is_match") and 
                  ocr_result.get("mrz_found") and 
                  not ela_result.get("is_tampered"))
    
    # 4. Record Usage & Billing
    billing_event = billing_meter.record_attempt(
        api_key, 
        session_id, 
        is_success, 
        failure_reason=failure_reason
    )

    # 5. Financial Ledger & Fingerprinting
    # We record the forensic hash of the results before redaction
    forensic_payload = {
        "match_score": match_result.get("score"),
        "ocr_extracted": ocr_result.get("text"),
        "is_tampered": ela_result.get("is_tampered")
    }
    fingerprint = ledger_manager.record_entry(
        api_key, 
        session_id, 
        forensic_payload, 
        billing_event["charge_amount"]
    )

    # 6. Privacy Redaction
    id_ref = "https://cdn.guardianids.com/test_mode_placeholder.jpg"
    if not is_test:
        id_ref = await storage_bridge.upload(io.BytesIO(id_bytes), f"{session_id}_id.jpg", id_card.content_type)
        audit_log = ela_engine.generate_audit_log(session_id, ela_result)
        audit_log["fingerprint"] = fingerprint
        await storage_bridge.upload(io.BytesIO(json.dumps(audit_log).encode('utf-8')), f"{session_id}_audit.json", "application/json")

    response = {
        "status": "verified" if is_success else "rejected",
        "session_id": session_id,
        "fingerprint": fingerprint,
        "forensics": ela_result,
        "biometrics": match_result,
        "billing": billing_event,
        "storage": {"id_url": id_ref}
    }

    return billing_meter.redact_result(response)

# --- OCR Endpoint (Document Verification — Step 1) ---

@app.post("/ocr", dependencies=[Depends(get_api_key)])
async def ocr_document(
    id_card: UploadFile = File(...),
    session_id: str = None
):
    """Extract text + face from an ID card document."""
    if not session_id:
        session_id = str(uuid.uuid4())

    id_bytes = await id_card.read()

    # Run OCR
    ocr_result = ocr_engine.extract_text(id_bytes)
    parsed = ocr_engine.parse_common_fields(ocr_result.get("all_fields", []))

    # Extract face from ID card
    face_result = face_engine.extract_face_from_id(id_bytes)
    id_face_b64 = face_result["face_base64"] if face_result else None

    # ELA forensics (light check)
    api_key = "dev_client"
    billing_config = billing_meter.get_org_config(api_key)
    is_test = not billing_config["is_live"]
    ela_result = {"is_tampered": False}
    if not is_test:
        ela_result = ela_engine.analyze(id_bytes)

    return {
        "status": "success",
        "session_id": session_id,
        "ocr": {
            "all_fields": ocr_result.get("all_fields", []),
            "raw_text": ocr_result.get("raw_text", ""),
            "mrz_found": ocr_result.get("mrz_found", False),
            "parsed": parsed,
        },
        "id_face": id_face_b64,
        "face_detected": id_face_b64 is not None,
        "forensics": ela_result,
    }


# --- Face Match Endpoint (Document Verification — Step 2 / Photo Match) ---

@app.post("/face-match", dependencies=[Depends(get_api_key)])
async def face_match(
    reference_face: UploadFile = File(...),
    selfie: UploadFile = File(...),
    session_id: str = None
):
    """Compare a selfie against a reference image (ID card or uploaded photo)."""
    if not session_id:
        session_id = str(uuid.uuid4())

    ref_bytes = await reference_face.read()
    selfie_bytes = await selfie.read()

    match_result = face_engine.match_selfie_to_id(ref_bytes, selfie_bytes)
    print(f"[face-match] engine={match_result.get('engine')} score={match_result.get('score')} match={match_result.get('is_match')}", flush=True)

    # Billing
    api_key = "dev_client"
    is_match = match_result.get("is_match", False)
    failure_reason = None if is_match else "BIOMETRIC_MISMATCH"
    billing_event = billing_meter.record_attempt(api_key, session_id, is_match, failure_reason=failure_reason)

    return {
        "status": "match" if is_match else "no_match",
        "session_id": session_id,
        "score": match_result.get("score", 0.0),
        "is_match": is_match,
        "error": match_result.get("error"),
        "platform": match_result.get("platform", "GuardianIds Biometric Core 1.0"),
        "billing": billing_event,
    }


# --- WebSocket ID Card Scanning ---

@app.websocket("/ws/id-scan")
async def websocket_id_scan(ws: WebSocket, api_key: str = Query(None)):
    """
    Real-time ID card scanning via WebSocket.
    Streams video frames from client, detects face on ID card,
    extracts OCR data, and returns results progressively.
    """
    if api_key not in ALLOWED_API_KEYS:
        await ws.close(code=4003, reason="Invalid API key")
        return

    await ws.accept()
    session_id = str(uuid.uuid4())

    await ws.send_json({
        "state": "CONNECTED",
        "session_id": session_id,
    })

    face_found = False
    try:
        while True:
            data = await ws.receive()

            if data.get("type") == "websocket.disconnect":
                break

            frame_bytes = None
            if "bytes" in data and data["bytes"]:
                frame_bytes = data["bytes"]
            elif "text" in data and data["text"]:
                try:
                    msg = json.loads(data["text"])
                    if "frame" in msg:
                        frame_bytes = base64.b64decode(msg["frame"])
                except (json.JSONDecodeError, KeyError):
                    pass

            if not frame_bytes:
                await ws.send_json({"state": "SCANNING", "face_detected": False})
                continue

            # Run face detection on the ID card frame
            face_result = await asyncio.to_thread(face_engine.extract_face_from_id, frame_bytes)

            if face_result is None:
                await ws.send_json({
                    "state": "SCANNING",
                    "face_detected": False,
                    "instruction": "Point camera at your ID card",
                })
                continue

            # Validate it's a document face (small), not a live face (large)
            img = cv2.imdecode(np.frombuffer(frame_bytes, np.uint8), cv2.IMREAD_COLOR)
            if img is not None:
                img_h, img_w = img.shape[:2]
                face_w_ratio = face_result["bbox"]["w"] / img_w
                face_h_ratio = face_result["bbox"]["h"] / img_h
                if face_w_ratio > 0.35 or face_h_ratio > 0.45:
                    await ws.send_json({
                        "state": "SCANNING",
                        "face_detected": False,
                        "instruction": "Position your ID card within the frame",
                    })
                    continue

            # Convert face bbox to relative coords (0-1) for client canvas
            rel_bbox = None
            if img is not None:
                img_h, img_w = img.shape[:2]
                b = face_result["bbox"]
                rel_bbox = {
                    "x": round(b["x"] / img_w, 4),
                    "y": round(b["y"] / img_h, 4),
                    "width": round(b["w"] / img_w, 4),
                    "height": round(b["h"] / img_h, 4),
                }

            # Document face found! Now run OCR
            await ws.send_json({
                "state": "FACE_FOUND",
                "face_detected": True,
                "face_bbox": rel_bbox,
                "instruction": "Face detected — scanning document...",
            })

            # Run OCR on the same frame — document must have text
            ocr_result = await asyncio.to_thread(ocr_engine.extract_text, frame_bytes)
            parsed = ocr_engine.parse_common_fields(ocr_result.get("all_fields", []))

            # Validate: a real ID document has text. No text = not a document.
            text_fields = ocr_result.get("all_fields", [])
            has_text = len(text_fields) >= 2  # At least 2 text fields on a real ID
            if not has_text:
                await ws.send_json({
                    "state": "SCANNING",
                    "face_detected": False,
                    "instruction": "Position your ID card within the frame",
                })
                continue

            # All checks passed: face (small) + text found = real document
            await ws.send_json({
                "state": "DONE",
                "session_id": session_id,
                "face_detected": True,
                "id_face": face_result["face_base64"],
                "face_bbox": rel_bbox,
                "ocr": {
                    "all_fields": ocr_result.get("all_fields", []),
                    "raw_text": ocr_result.get("raw_text", ""),
                    "mrz_found": ocr_result.get("mrz_found", False),
                    "parsed": parsed,
                },
                "instruction": "ID Scanned!",
            })
            face_found = True
            # Keep connection open briefly for client to process, then it will close
            await asyncio.sleep(1)
            return

    except WebSocketDisconnect:
        pass
    except Exception as e:
        try:
            await ws.send_json({"state": "ERROR", "instruction": str(e)})
        except Exception:
            pass


# --- AUDIT HUB: Signed URL Generation ---

@app.get("/audit/{session_id}/view", dependencies=[Depends(get_api_key)])
async def get_audit_url(session_id: str):
    """Generates a pre-signed URL for viewing the forensic images in the dashboard."""
    # Logic to fetch filename from DB (MOCKED for now)
    filename = f"{session_id}_id.jpg"
    url = storage_bridge.generate_signed_url(filename, expires_in=600)
    return {"status": "success", "signed_url": url}

# --- OTP Routes ---
@app.post("/otp/send", dependencies=[Depends(get_api_key)])
async def send_otp(phone: str = Body(..., embed=True)):
    api_key = "dev_client"
    config = billing_meter.get_org_config(api_key)
    if not config["is_live"]:
        raise HTTPException(status_code=403, detail="SMS_OTP_DISABLED: Features gated for production only.")
    return otp_service.send_otp(phone)

@app.post("/otp/verify", dependencies=[Depends(get_api_key)])
async def verify_otp(pin_id: str = Body(...), pin: str = Body(...)):
    verified = otp_service.verify_otp(pin_id, pin)
    return {"status": "success" if verified else "failed", "verified": verified}

# --- WebSocket Liveness ---

@app.websocket("/ws/liveness")
async def websocket_liveness(ws: WebSocket, api_key: str = Query(None)):
    """
    Real-time liveness detection via WebSocket.

    Server-controlled pacing — each stage requires sustained detection
    before advancing. Progress is tracked server-side and sent to client.

    Stages: CENTERING -> HOLD_STILL -> SMILE -> CAPTURING -> DONE
    """
    if api_key not in ALLOWED_API_KEYS:
        await ws.close(code=4003, reason="Invalid API key")
        return

    await ws.accept()

    session_id = str(uuid.uuid4())

    # Stage tracking — each stage needs N consecutive passing frames
    current_stage = "CENTERING"
    stage_frames = 0
    total_progress = 0
    spoof_frames = 0
    face_lost_frames = 0
    stage_start_time = time.time()
    prev_stage_for_timer = "CENTERING"
    stage_still_frames = 0
    stage_action_allowed = False

    # How many consecutive good frames needed per stage
    STAGE_REQUIREMENTS = {
        "CENTERING": 8,        # ~1.6s at 5fps
        "HOLD_STILL": 8,      # ~1.6s — eyes open, steady
        "FLASH_BASELINE": 3,  # ~0.6s — capture pre-flash face color
        "FLASH_RED": 3,        # 3 of ~5 frames must show reflection
        "FLASH_GREEN": 3,
        "FLASH_BLUE": 3,
        "BLINK": 1,           # Just need one blink detected
        "TURN_HEAD": 4,       # ~0.8s — head turned either direction
        "TURN_LEFT": 4,
        "TURN_RIGHT": 4,
        "NOD": 1,             # Just need nod detected (2 direction changes)
        "MOUTH_OPEN": 5,      # ~1.0s — open mouth wide
        "CAPTURING": 5,       # ~1.0s — relaxed for arm's length
    }

    STAGE_INSTRUCTIONS = {
        "CENTERING": "Position your face in the frame",
        "HOLD_STILL": "Hold still — look at the camera",
        "FLASH_BASELINE": "Hold still...",
        "FLASH_RED": "Hold still...",
        "FLASH_GREEN": "Hold still...",
        "FLASH_BLUE": "Hold still...",
        "BLINK": "Blink your eyes",
        "TURN_HEAD": "Turn your head",
        "TURN_LEFT": "Turn your head to the left",
        "TURN_RIGHT": "Now turn your head to the right",
        "NOD": "Nod your head up and down",
        "MOUTH_OPEN": "Open your mouth",
        "CAPTURING": "Hold still...",
    }

    FLASH_COLOR_MAP = {
        "FLASH_RED": "#ff0000",
        "FLASH_GREEN": "#00ff00",
        "FLASH_BLUE": "#0000ff",
    }

    # Random flash sequence (2 colors from pool) — server-controlled, not client-skippable
    flash_sequence = random.sample(["FLASH_RED", "FLASH_GREEN", "FLASH_BLUE"], k=2)

    # Default full stage order (overridden by client SET_CHALLENGES)
    stage_order = ["CENTERING", "FLASH_BASELINE"] + flash_sequence + ["TURN_HEAD", "NOD", "MOUTH_OPEN", "CAPTURING"]
    flash_pass_count = 0
    flash_total_frames = 0

    try:
        liveness_engine.reset_tracking()

        await ws.send_json({
            "state": "CONNECTED",
            "session_id": session_id,
            "instruction": "Liveness session started",
            "progress": 0,
        })

        # Wait for optional SET_CHALLENGES from client (Opay-style: 2 challenges)
        # or fall back to default full stage order
        while current_stage in stage_order:
            data = await ws.receive()

            if data.get("type") == "websocket.disconnect":
                break

            frame_bytes = None
            if "bytes" in data and data["bytes"]:
                frame_bytes = data["bytes"]
            elif "text" in data and data["text"]:
                try:
                    msg = json.loads(data["text"])
                    if msg.get("type") == "SET_CHALLENGES":
                        # Client sends which challenges to run (e.g. ["BLINK", "TURN_LEFT"])
                        # Server ALWAYS injects flash stages — not client-controllable
                        allowed = {"BLINK", "TURN_HEAD", "TURN_LEFT", "TURN_RIGHT", "NOD", "MOUTH_OPEN"}
                        challenges = [c for c in msg.get("challenges", []) if c in allowed]
                        if challenges:
                            stage_order = ["CENTERING", "FLASH_BASELINE"] + flash_sequence + challenges + ["CAPTURING"]
                            print(f"[WS] Challenges set: {stage_order}", flush=True)
                        continue
                    elif "frame" in msg:
                        frame_bytes = base64.b64decode(msg["frame"])
                except (json.JSONDecodeError, KeyError):
                    pass

            if not frame_bytes:
                await ws.send_json({"state": "ERROR", "instruction": "Invalid frame data", "progress": total_progress})
                continue

            is_flash_stage = current_stage in ("FLASH_BASELINE", "FLASH_RED", "FLASH_GREEN", "FLASH_BLUE")

            result = await asyncio.to_thread(liveness_engine.analyze_frame, frame_bytes, current_stage)

            # Skip MiniFASNet + device motion checks during FLASH stages
            # (the flash itself IS the anti-spoof — colored screen confuses these checks)
            if not is_flash_stage:
                # Anti-spoof check (MiniFASNet)
                if result.get("is_spoof"):
                    spoof_frames += 1
                    if spoof_frames >= 3:
                        await ws.send_json({
                            "state": "SPOOF_DETECTED",
                            "instruction": "Please use your real face",
                            "progress": total_progress,
                            "spoof_confidence": result.get("spoof_confidence", 0),
                        })
                        continue
                else:
                    spoof_frames = max(0, spoof_frames - 1)

                # Device motion check
                if result.get("is_device_motion"):
                    await ws.send_json({
                        "state": current_stage,
                        "instruction": "Hold your device steady",
                        "progress": total_progress,
                        "face_detected": result.get("face_detected", False),
                        "stage": current_stage,
                        "device_motion": True,
                    })
                    continue

            # ── Anti-replay challenge-response system ──
            # 1. Track stage timing
            if current_stage != prev_stage_for_timer:
                stage_start_time = time.time()
                prev_stage_for_timer = current_stage
                stage_still_frames = 0       # frames where face is still (no action happening)
                stage_action_allowed = False  # action only allowed after stillness verified
            stage_elapsed = time.time() - stage_start_time
            is_challenge = current_stage in ("BLINK", "TURN_HEAD", "TURN_LEFT", "TURN_RIGHT", "NOD", "MOUTH_OPEN")

            # 2. For challenges: require STILLNESS first, then action
            # A pre-recorded video has continuous motion — it can't be still on command
            if is_challenge and not stage_action_allowed:
                # Check if face is currently "still" (no blink, no turn, no nod happening)
                face_is_still = (
                    result.get("eyes_open", True) and           # eyes open (not blinking)
                    not result.get("mouth_open", False) and     # mouth closed
                    result.get("is_centered", False)            # face centered
                )
                if face_is_still:
                    stage_still_frames += 1
                else:
                    stage_still_frames = max(0, stage_still_frames - 1)

                # Need 4 consecutive still frames (~0.8s) before action is accepted
                if stage_still_frames >= 4:
                    stage_action_allowed = True

            # 3. Timeout: if challenge not completed in 8 seconds, re-randomize
            if is_challenge and stage_elapsed > 8.0 and not stage_action_allowed:
                # Reset this challenge — the video couldn't be still
                stage_still_frames = 0
                stage_start_time = time.time()
                liveness_engine.reset_blink()
                liveness_engine.reset_nod()
                liveness_engine.reset_turns()

            # Determine if current stage passes
            stage_passed = False

            if current_stage == "CENTERING":
                stage_passed = result.get("is_centered", False)
            elif current_stage == "HOLD_STILL":
                stage_passed = result.get("is_centered", False) and result.get("eyes_open", False)
            elif current_stage == "FLASH_BASELINE":
                # Capture pre-flash face color baseline
                print(f"[FLASH_BASELINE] face={result.get('face_detected')} centered={result.get('is_centered')}", flush=True)
                if result.get("face_detected") and result.get("is_centered"):
                    baseline_result = await asyncio.to_thread(
                        liveness_engine.capture_flash_baseline, frame_bytes
                    )
                    stage_passed = baseline_result.get("baseline_captured", False)
            elif current_stage in ("FLASH_RED", "FLASH_GREEN", "FLASH_BLUE"):
                # Analyze face for color reflection from screen flash
                print(f"[{current_stage}] analyzing frame {flash_total_frames}", flush=True)
                color = current_stage.replace("FLASH_", "").lower()
                flash_result = await asyncio.to_thread(
                    liveness_engine.analyze_flash_reflection, frame_bytes, color
                )
                flash_total_frames += 1
                if flash_result.get("flash_detected"):
                    flash_pass_count += 1
                    stage_passed = True
                # Hard fail: 8 frames analyzed, fewer than 2 show reflection = video replay
                if flash_total_frames >= 8 and flash_pass_count < 2:
                    await ws.send_json({
                        "state": "SPOOF_DETECTED",
                        "instruction": "Please use your real face",
                        "progress": total_progress,
                    })
                    return
            elif current_stage == "TURN_HEAD":
                stage_passed = stage_action_allowed and (result.get("turned_left", False) or result.get("turned_right", False))
            elif current_stage == "TURN_LEFT":
                stage_passed = stage_action_allowed and result.get("turned_left", False)
            elif current_stage == "TURN_RIGHT":
                stage_passed = stage_action_allowed and result.get("turned_right", False)
            elif current_stage == "BLINK":
                stage_passed = stage_action_allowed and result.get("face_detected", False) and result.get("blink_detected", False)
            elif current_stage == "NOD":
                stage_passed = stage_action_allowed and result.get("face_detected", False) and result.get("nod_detected", False)
            elif current_stage == "MOUTH_OPEN":
                stage_passed = stage_action_allowed and result.get("face_detected", False) and result.get("mouth_open", False)
            elif current_stage == "CAPTURING":
                stage_passed = result.get("face_detected", False)

            if stage_passed:
                stage_frames += 1
            else:
                active_challenge = current_stage in ("BLINK", "TURN_HEAD", "TURN_LEFT", "TURN_RIGHT", "NOD", "MOUTH_OPEN")

                if not result.get("face_detected"):
                    face_lost_frames += 1
                    if face_lost_frames >= 5:
                        # Only reset after 5 consecutive lost frames
                        stage_frames = 0
                        if not active_challenge:
                            current_stage = "CENTERING"
                            total_progress = 0
                        await ws.send_json({
                            "state": "NO_FACE",
                            "instruction": "Face lost — look at the camera",
                            "progress": total_progress,
                            "stage": current_stage,
                        })
                    continue
                else:
                    face_lost_frames = 0

                if not active_challenge and not stage_passed:
                    stage_frames = max(0, stage_frames - 1)

            # Calculate progress within current stage
            required = STAGE_REQUIREMENTS.get(current_stage, 5)
            stage_pct = min(stage_frames / required, 1.0)

            # Calculate total progress — evenly distributed across stages
            num_stages = len(stage_order)
            stage_idx = stage_order.index(current_stage)
            per_stage = 100.0 / num_stages
            base_progress = per_stage * stage_idx
            current_stage_progress = per_stage * stage_pct
            total_progress = int(min(base_progress + current_stage_progress, 99))

            # Check if current stage is complete
            if stage_frames >= required:
                stage_idx = stage_order.index(current_stage)
                if stage_idx + 1 < len(stage_order):
                    # Advance to next stage
                    current_stage = stage_order[stage_idx + 1]
                    stage_frames = 0
                    # Reset relevant tracking when entering a new stage
                    if current_stage == "BLINK":
                        liveness_engine.reset_blink()
                    elif current_stage == "NOD":
                        liveness_engine.reset_nod()
                    elif current_stage in ("TURN_HEAD", "TURN_LEFT", "TURN_RIGHT"):
                        liveness_engine.reset_turns()
                    elif current_stage in ("FLASH_RED", "FLASH_GREEN", "FLASH_BLUE"):
                        liveness_engine.reset_flash()
                        flash_pass_count = 0
                        flash_total_frames = 0
                else:
                    # All stages complete!
                    total_progress = 100
                    await ws.send_json({
                        "state": "CAPTURED",
                        "instruction": "Liveness verified!",
                        "session_id": session_id,
                        "progress": 100,
                        "is_smiling": True,
                    })
                    await asyncio.sleep(0.5)
                    await ws.send_json({
                        "state": "DONE",
                        "session_id": session_id,
                        "instruction": "Verification complete",
                        "liveness_passed": True,
                        "progress": 100,
                    })
                    return

            # Send current state to client
            response_state = current_stage
            if not result.get("face_detected"):
                response_state = "NO_FACE"

            response = {
                "state": response_state,
                "instruction": STAGE_INSTRUCTIONS.get(current_stage, ""),
                "progress": total_progress,
                "face_detected": result.get("face_detected", False),
                "stage": current_stage,
                "stage_progress": round(stage_pct * 100),
            }
            # Send flash color to client so it shows the color overlay
            if current_stage in FLASH_COLOR_MAP:
                response["flash_color"] = FLASH_COLOR_MAP[current_stage]
            await ws.send_json(response)

    except WebSocketDisconnect:
        pass
    except Exception as e:
        try:
            await ws.send_json({"state": "ERROR", "instruction": str(e), "progress": total_progress})
        except Exception:
            pass
