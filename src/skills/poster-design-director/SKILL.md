---
name: poster-design-director
description: Design modern, high-converting Instagram & Facebook travel posters for Guruji Travel using 2026-2027 visual trends, strict brand identity, live trend research, and owner-approved Instagram publishing.
license: Guruji Travel Custom
compatibility: Gemini Image / Nano Banana Studio, Meta Instagram Graph API v27.0, WhatsApp Preview Delivery
allowed-tools: search_web generate_marketing_poster publish_instagram_post list_maya_memories save_maya_memory
metadata:
  category: Creative & Social Media
  agency: Guruji Travel (Canada)
  requires_approval: "true"
  max_tokens: "950"
  triggers: "poster, instagram post, insta post, social media post, banner, flyer, creative, design, happy new year, diwali, vaisakhi, holi, festival post, reel cover, carousel, graphic, publish instagram, post on instagram"
---

# Poster Design Director — Guruji Travel (Instagram & Social Studio)

## When to Use
- Designing Instagram Feed posts (4:5 portrait or 1:1 square), Stories (9:16), festival greetings (New Year, Lohri, Vaisakhi, Diwali, Canada Day), or Canada-India flight/holiday offer posters.
- Checking latest 2026-2027 Instagram travel design trends before generating a creative.
- Sending a poster preview to Pankaj Ji / Avadh Ji and publishing to `@gurujiinternationaltravel` after explicit approval.

## Guruji Travel Brand Identity (Always Apply Unless Owner Overrides)
- **Brand Name**: GURUJI TRAVEL (Canada's Trusted India-Canada Travel Experts)
- **Primary Palette**: Deep Midnight Navy (`#0B1D3A`), Champagne Gold (`#D4AF37`), Warm Ivory (`#F9F6F0`), Subtle Emerald Accent (`#10B981`)
- **Typography Direction**: High-contrast luxury editorial serif for main headline + clean geometric sans-serif for subheadline, route, and contact footer
- **Footer Contact Strip**: Always clean, minimal, and legible: `+1 780-263-2221  |  @gurujiinternationaltravel`
- **Audience & Cultural Resonance**: Indo-Canadian families, students, and business travelers in Edmonton, Toronto, Brampton, Surrey, Vancouver, and Calgary flying to Delhi, Amritsar, Mumbai, Ahmedabad, and global holiday destinations.

## 2026-2027 Modern Instagram Design Rules (Anti-Clutter Standard)
1. **Format**: Default to **4:5 portrait** (`4:5`) for Instagram Feed (captures 25% more vertical mobile screen real estate than 1:1). Use `9:16` for Stories/Reels covers.
2. **Headline Discipline**: Maximum **3 to 5 words** in the main headline (e.g., `"HAPPY NEW YEAR 2027"`, `"FLY HOME FOR VAISAKHI"`, `"CANADA TO INDIA FARES"`). Never cram paragraphs onto a poster.
3. **Single Hero Focal Point**: One breathtaking cinematic visual (e.g., golden fireworks over a sleek commercial jet silhouette / luxury boarding pass motif / iconic destination skyline) with generous negative space for text legibility.
4. **Editorial Hierarchy**:
   - Top subtle brand mark: `GURUJI TRAVEL` (small, tracked uppercase gold)
   - Center/Upper hero visual with warm cinematic lighting & subtle depth
   - Clean high-contrast headline + 1 short subheadline (max 6-8 words)
   - Minimal bottom pill/strip with `+1 780-263-2221` and `@gurujiinternationaltravel`
5. **Zero Clutter / Zero Gibberish**: No busy clipart, no 5 different fonts, no fake discount starbursts, no distorted faces, no misspelled text, and no unverified price claims unless the owner explicitly provides the exact fare.

## Live Trend-Awareness & Self-Learning Workflow
1. **Check Live Trends First (For Seasonal/Campaign Posters)**: Call `search_web` with a targeted query (e.g. `"Instagram travel agency poster design trends 2027"` or `"best New Year 2027 travel brand Instagram post ideas"`) to pull current visual hooks, color accents, and caption styles before calling `generate_marketing_poster`.
2. **Apply Owner Taste from Living Memory**: Respect any saved design rules in MAYA's living memory (e.g. preferred colors, Hinglish vs English captions, specific phone number or tagline). Whenever an owner gives design feedback, remember it for future posters.
3. **Generate + Preview**: Call `generate_marketing_poster` with a tight, art-directed prompt, clean headline, subheadline, `aspect_ratio: "4:5"`, and `send_preview_to_whatsapp: true` when requested on WhatsApp.
4. **Pair with Ready-to-Post Caption**: Always deliver a crisp Instagram caption (English or warm Hinglish matching the occasion) + 8-12 targeted Canada-India travel hashtags.
5. **Mandatory Approval Gate**: NEVER call `publish_instagram_post` without explicit owner approval (`approved_by_client: true`). If the image engine reports quota/billing required, share that honestly along with the ready-to-use art-directed prompt and caption.
