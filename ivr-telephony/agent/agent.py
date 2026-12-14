"""Self-hosted LiveKit Voice AI Agent with Gemini Realtime, Silero VAD, and SIP DTMF webhook."""

import asyncio
import json
import logging
import os

import httpx
from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import Agent, AgentSession, JobContext, WorkerOptions, cli
from livekit.plugins import google, silero

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("sakhi-ivr-agent")

DTMF_WEBHOOK_URL = os.getenv("DTMF_WEBHOOK_URL", "http://127.0.0.1:8000/api/dtmf/callback")
AGENT_NAME = os.getenv("LIVEKIT_AGENT_NAME", "sakhi-ivr-agent")

DEFAULT_INSTRUCTIONS = (
    "You are Sakhi, a polite, clear voice AI assistant for Self-Help Group (SHG) members. "
    "Greet the caller warmly, explain the order or prompt clearly in simple words, and ask them "
    "to either speak their answer (Yes or No) or press 1 to confirm, 2 to reject, 0 for help, "
    "or # to repeat."
)


async def post_dtmf_webhook(room_name: str, digit: str, caller_id: str) -> None:
    if not DTMF_WEBHOOK_URL:
        return
    payload = {
        "room_name": room_name,
        "digit": digit,
        "caller_id": caller_id,
    }
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(DTMF_WEBHOOK_URL, json=payload)
            logger.info("DTMF webhook posted (%s) -> HTTP %s", payload, resp.status_code)
    except Exception as exc:
        logger.error("Failed to send DTMF webhook (%s): %s", DTMF_WEBHOOK_URL, exc)


async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect(auto_subscribe=True)

    # Parse custom prompt context passed via Room metadata or Job metadata on outbound calls.
    call_context = ""
    raw_meta = ctx.job.metadata or ctx.room.metadata
    if raw_meta:
        try:
            meta_json = json.loads(raw_meta)
            call_context = str(meta_json.get("context", "")).strip()
        except json.JSONDecodeError:
            call_context = raw_meta.strip()

    instructions = DEFAULT_INSTRUCTIONS
    if call_context:
        instructions = f"{DEFAULT_INSTRUCTIONS}\n\nCALL CONTEXT:\n{call_context}"

    # Listen for SIP DTMF keypad events (`1`, `2`, `0`, `#`, etc.)
    @ctx.room.on("sip_dtmf_received")
    def on_sip_dtmf(dtmf_event: rtc.SipDTMF) -> None:
        digit = (dtmf_event.digit or "").strip()
        participant = dtmf_event.participant
        caller_id = (
            participant.attributes.get("sip.phoneNumber")
            or participant.identity
            or "unknown"
        ) if participant else "unknown"
        logger.info("SIP DTMF received: digit=%r caller_id=%s room=%s", digit, caller_id, ctx.room.name)
        if digit in {"1", "2", "0", "#", "*", "3", "4", "5", "6", "7", "8", "9"}:
            asyncio.create_task(post_dtmf_webhook(ctx.room.name, digit, caller_id))

    model = google.beta.realtime.RealtimeModel(
        model="gemini-2.0-flash-exp",
        voice="Aoede",
        instructions=instructions,
    )

    session = AgentSession(
        vad=silero.VAD.load(),
        llm=model,
        allow_interruptions=True,  # Supports natural barge-in
    )

    agent = Agent(instructions=instructions)
    await session.start(room=ctx.room, agent=agent)

    greeting_prompt = (
        f"Greet the caller now and clearly read this message: {call_context}. "
        "Ask them to say Yes or press 1 to confirm, or say No or press 2 to decline."
        if call_context
        else "Greet the caller warmly from SakhiSetu IVR. Ask how you can help, or tell them to press 1 for Yes, 2 for No, or 0 for help."
    )
    await session.generate_reply(instructions=greeting_prompt)


if __name__ == "__main__":
    cli.run_app(
        WorkerOptions(
            entrypoint_fnc=entrypoint,
            agent_name=AGENT_NAME,
        )
    )
