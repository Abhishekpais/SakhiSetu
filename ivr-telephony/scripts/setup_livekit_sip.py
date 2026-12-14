"""Idempotently provisions LiveKit Inbound SIP Trunk, Dispatch Rule, and Outbound SIP Trunk."""

import asyncio
import os
import sys

from dotenv import load_dotenv
from livekit import api
from livekit.protocol import sip as proto_sip

load_dotenv()

LIVEKIT_URL = os.getenv("LIVEKIT_URL", "http://127.0.0.1:7880").replace("ws://", "http://").replace("wss://", "https://")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "devkey")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "secret")
AGENT_NAME = os.getenv("LIVEKIT_AGENT_NAME", "sakhi-ivr-agent")


async def ensure_inbound_trunk(lk: api.LiveKitAPI) -> str:
    existing = await lk.sip.list_sip_inbound_trunk(proto_sip.ListSIPInboundTrunkRequest())
    for trunk in existing.items:
        if trunk.name == "FreeSWITCH Inbound (8888)" or "8888" in trunk.numbers:
            print(f"[OK] Inbound SIP trunk already exists: {trunk.sip_trunk_id}")
            return trunk.sip_trunk_id

    trunk = await lk.sip.create_sip_inbound_trunk(
        proto_sip.CreateSIPInboundTrunkRequest(
            trunk=proto_sip.SIPInboundTrunkInfo(
                name="FreeSWITCH Inbound (8888)",
                numbers=["8888"],
                allowed_addresses=["127.0.0.1/32"],
            )
        )
    )
    print(f"[CREATED] Inbound SIP trunk: {trunk.sip_trunk_id}")
    return trunk.sip_trunk_id


async def ensure_dispatch_rule(lk: api.LiveKitAPI, inbound_trunk_id: str) -> str:
    existing = await lk.sip.list_sip_dispatch_rule(proto_sip.ListSIPDispatchRuleRequest())
    for rule in existing.items:
        if rule.name == "IVR Inbound Dispatch (ivr-call-)":
            print(f"[OK] SIP dispatch rule already exists: {rule.sip_dispatch_rule_id}")
            return rule.sip_dispatch_rule_id

    rule = await lk.sip.create_sip_dispatch_rule(
        proto_sip.CreateSIPDispatchRuleRequest(
            name="IVR Inbound Dispatch (ivr-call-)",
            trunk_ids=[inbound_trunk_id],
            rule=proto_sip.SIPDispatchRule(
                dispatch_rule_individual=proto_sip.SIPDispatchRuleIndividual(
                    room_prefix="ivr-call-",
                )
            ),
            room_config=api.RoomConfiguration(
                agents=[api.RoomAgentDispatch(agent_name=AGENT_NAME)],
            ),
        )
    )
    print(f"[CREATED] SIP dispatch rule: {rule.sip_dispatch_rule_id}")
    return rule.sip_dispatch_rule_id


async def ensure_outbound_trunk(lk: api.LiveKitAPI) -> str:
    existing = await lk.sip.list_sip_outbound_trunk(proto_sip.ListSIPOutboundTrunkRequest())
    for trunk in existing.items:
        if trunk.name == "FreeSWITCH Outbound (127.0.0.1:5080)" or trunk.address == "127.0.0.1:5080":
            print(f"[OK] Outbound SIP trunk already exists: {trunk.sip_trunk_id}")
            return trunk.sip_trunk_id

    trunk = await lk.sip.create_sip_outbound_trunk(
        proto_sip.CreateSIPOutboundTrunkRequest(
            trunk=proto_sip.SIPOutboundTrunkInfo(
                name="FreeSWITCH Outbound (127.0.0.1:5080)",
                address="127.0.0.1:5080",
                numbers=["1001", "8888"],
            )
        )
    )
    print(f"[CREATED] Outbound SIP trunk: {trunk.sip_trunk_id}")
    return trunk.sip_trunk_id


async def main() -> None:
    lk = api.LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
    try:
        inbound_id = await ensure_inbound_trunk(lk)
        dispatch_id = await ensure_dispatch_rule(lk, inbound_id)
        outbound_id = await ensure_outbound_trunk(lk)
        print("\nSetup complete:")
        print(f"  LIVEKIT_INBOUND_TRUNK_ID={inbound_id}")
        print(f"  LIVEKIT_DISPATCH_RULE_ID={dispatch_id}")
        print(f"  LIVEKIT_OUTBOUND_TRUNK_ID={outbound_id}")
    except Exception as exc:
        print(f"[ERROR] Failed to provision LiveKit SIP trunks: {exc}", file=sys.stderr)
        sys.exit(1)
    finally:
        await lk.aclose()


if __name__ == "__main__":
    asyncio.run(main())
