import os
import anthropic

SYSTEM_PROMPT = """You draft internal approval notes for a funding organization.
Rules that cannot be broken:
- No adjectives that glorify or embellish. Never use: remarkable, impactful, transformative, innovative, dedicated, passionate, committed, inspiring, powerful, strong, vibrant, dynamic.
- Cold, understated, direct tone throughout.
- Express the writer's views and apprehensions — not objective facts.
- Short sentences. Simple words. No jargon.
- State concerns plainly. Do not soften or hedge concerns.
- Recommendation is stated once, directly, at the end. No hedging.
- Maximum 400 words.
- Structure: one-line summary, then apprehensions and observations, then recommendation.
Use the provided reference documents to match tone and structure exactly. Prioritise the most recently saved reference documents."""

_client: anthropic.Anthropic | None = None


def get_client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        _client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY", ""))
    return _client


def _build_system_prompt(style_notes: str) -> str:
    prompt = SYSTEM_PROMPT
    if style_notes.strip():
        prompt += f"\n\nAdditional house style guidance (apply these on top of the rules above):\n{style_notes.strip()}"
    return prompt


def generate_draft(
    org_name: str,
    sector: str,
    grant_amount: str,
    org_description: str,
    concerns: str,
    recommendation: str,
    context_docs: list[dict],
    style_notes: str = "",
) -> str:
    context_text = ""
    if context_docs:
        context_text = "\n\n--- REFERENCE DOCUMENTS ---"
        for i, doc in enumerate(context_docs, 1):
            source = doc["metadata"].get("source", "unknown")
            filename = doc["metadata"].get("filename", "unknown")
            context_text += f"\n\n[Reference {i} — {source}/{filename}]\n{doc['text']}"

    user_message = (
        f"Draft an internal approval note for the following grant application.\n\n"
        f"Organisation: {org_name}\n"
        f"Sector: {sector}\n"
        f"Grant amount requested: {grant_amount}\n"
        f"What the organisation does: {org_description}\n"
        f"Concerns and apprehensions: {concerns}\n"
        f"Recommendation: {recommendation}"
        f"{context_text}\n\n"
        f"Write the approval note now."
    )

    message = get_client().messages.create(
        model="claude-sonnet-4-6",
        max_tokens=1024,
        system=[
            {
                "type": "text",
                "text": _build_system_prompt(style_notes),
                "cache_control": {"type": "ephemeral"},
            }
        ],
        messages=[{"role": "user", "content": user_message}],
    )

    return message.content[0].text
