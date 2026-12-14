"""FastAPI Outbound Call Trigger & DTMF Webhook Receiver (port 8000)."""

import json
import logging
import os
import time
from typing import Optional

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from livekit import api
from livekit.protocol import sip as proto_sip
from pydantic import BaseModel, Field

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("ivr-webhook-server")

LIVEKIT_URL = os.getenv("LIVEKIT_URL", "http://127.0.0.1:7880").replace("ws://", "http://").replace("wss://", "https://")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "devkey")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "secret")
AGENT_NAME = os.getenv("LIVEKIT_AGENT_NAME", "sakhi-ivr-agent")
ENV_OUTBOUND_TRUNK_ID = os.getenv("LIVEKIT_OUTBOUND_TRUNK_ID", "")

app = FastAPI(title="Self-Hosted IVR Telephony API", version="1.0.0")


class OutboundCallRequest(BaseModel):
    to: str = Field(..., min_length=2, description="Target SIP extension (e.g. 1001) or phone (+91...)")
    context: str = Field(..., min_length=1, description="Prompt context for the Voice AI agent")
    order_id: Optional[str] = Field(default="", description="Optional SakhiSetu order ID for vote tracking")
    caller_id: Optional[str] = Field(default="1001", description="Outbound caller ID")


class DtmfCallbackPayload(BaseModel):
    room_name: str
    digit: str
    caller_id: str


async def resolve_outbound_trunk_id(lk: api.LiveKitAPI) -> str:
    if ENV_OUTBOUND_TRUNK_ID:
        return ENV_OUTBOUND_TRUNK_ID
    trunks = await lk.sip.list_sip_outbound_trunk(proto_sip.ListSIPOutboundTrunkRequest())
    if not trunks.items:
        raise HTTPException(
            status_code=500,
            detail="No LiveKit Outbound SIP Trunk found. Run scripts/setup_livekit_sip.py first.",
        )
    return trunks.items[0].sip_trunk_id


@app.post("/api/call/outbound")
async def trigger_outbound_call(body: OutboundCallRequest):
    room_name = f"ivr-out-{int(time.time() * 1000)}"
    metadata = json.dumps({"context": body.context, "to": body.to, "order_id": body.order_id or ""})

    lk = api.LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
    try:
        trunk_id = await resolve_outbound_trunk_id(lk)

        # 1. Create room with call context metadata
        await lk.room.create_room(
            api.CreateRoomRequest(name=room_name, metadata=metadata)
        )

        # 2. Dispatch Voice AI agent into the room with custom context
        dispatch = await lk.agent_dispatch.create_dispatch(
            api.CreateAgentDispatchRequest(
                agent_name=AGENT_NAME,
                room=room_name,
                metadata=metadata,
            )
        )

        # 3. Ring target via FreeSWITCH Outbound SIP Trunk
        participant = await lk.sip.create_sip_participant(
            proto_sip.CreateSIPParticipantRequest(
                sip_trunk_id=trunk_id,
                sip_call_to=body.to,
                room_name=room_name,
                participant_identity=f"sip-{body.to}",
                participant_name=f"Callee {body.to}",
                sip_number=body.caller_id or "1001",
                play_ringtone=True,
            )
        )

        return {
            "ok": True,
            "room_name": room_name,
            "sip_trunk_id": trunk_id,
            "dispatch_id": dispatch.id,
            "participant_id": participant.participant_id,
            "sip_call_id": participant.sip_call_id,
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Outbound SIP call failed")
        raise HTTPException(status_code=502, detail=f"Outbound call failed: {exc}") from exc
    finally:
        await lk.aclose()


@app.post("/api/dtmf/callback")
async def receive_dtmf_callback(payload: DtmfCallbackPayload):
    logger.info(
        "[DTMF CALLBACK] room=%s caller=%s pressed digit=%s",
        payload.room_name,
        payload.caller_id,
        payload.digit,
    )
    sakhi_vote_url = os.getenv("SAKHISeTU_VOTE_URL", "http://127.0.0.1:3000/api/ivr/vote")
    if sakhi_vote_url and payload.digit in {"1", "2"}:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                await client.post(
                    sakhi_vote_url,
                    json={
                        "callerPhone": payload.caller_id,
                        "callId": payload.room_name,
                        "digit": payload.digit,
                    },
                )
        except Exception as exc:
            logger.warning("Forwarding DTMF to SakhiSetu failed: %s", exc)
    return {"ok": True, "received": payload.model_dump()}


@app.get("/health")
async def health():
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
