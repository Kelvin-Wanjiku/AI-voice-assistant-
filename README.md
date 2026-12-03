# Milo

An AI companion for older adults that remembers what matters to them.

## Using Milo on this computer (Windows)

1. Once, and after copying a new version: double-click **Build Milo.bat**. It installs what's needed,
   downloads Milo's voice (once) and builds the app.
2. Every day: double-click **Start Milo.bat**. Milo opens in the browser at http://localhost:8000.
   Close the black window to stop Milo.
3. Optional: double-click **Start Milo with Windows.bat** so Milo starts by itself when you log in
   (run it again to switch that off).

Settings and keys still go in `backend/.env` (see `backend/.env.example`). For developing, the two terminals
(`uvicorn app.main:app --reload` and `npm run dev`) work as before.

## Project layout

```
milo/
├── backend/                 Python + FastAPI (AI logic, memory, tools, planner)
└── frontend/                React + TypeScript (what the user sees)
    └── src/
        ├── main.tsx         Starts the app
        ├── App.tsx          The frame: menu + which screen to show
        ├── types.ts         Shapes of Milo's data (plans, memories, messages)
        ├── api.ts           Talks to the backend
        ├── styles.css       All the styling
        ├── auth/            Logging in: the login screen, and sending the login key
        ├── screens/         One file per screen: Home, Chat, My day, Settings (About me is in Settings)
        ├── components/      Pieces used on several screens (menu, icons, status)
        ├── data/            Shared data store + sample data
        ├── voice/           Talking: listening, speaking, the voice conversation
        └── utils/           Small helpers (dates and times)
```

## Progress

- Phase 1: foundation. Done.
- Phase 2: four screens with navigation, using sample data. Done.
- Phase 3: Milo's AI brain. The Chat screen gets real replies. Done.
- Phase 4: memory. Milo remembers useful things across sessions; About me shows and manages them. Done.
- Phase 5: live information. Weather, news (personal to your interests), recipes and web search. Done.
- Phase 6: planner and reminders. My day is real; Milo adds and changes plans in conversation; reminders pop up. Done.
- Phase 7: voice. Talk to Milo with one big button; Milo answers out loud in a natural voice,
  listens for your reply, and says reminders out loud. Done.
- Phase 8: Milo starts conversations by itself, when you allow it: a morning check-in, follow-ups
  ("How's your back today?"), weather warnings before you go out, an evening chat, and a chat after a quiet spell. Done.
- Phase 9: accounts (sign up, log in, stay logged in), each person's data private; a new look; Settings;
  medicine reminders; contacts and a help button; hearing and eyesight settings; security; one-click start. Done.

## Milo's brain (Phase 3)

- `backend/app/personality.py`: who Milo is and how it talks. Edit this to change Milo's manner.
- `backend/app/llm.py`: the only file that talks to the AI provider.
- `backend/app/routes/chat.py`: the `/api/chat` address the Chat screen sends messages to.

Milo works with several free AI providers. Choose one in `backend/.env`:

```
LLM_PROVIDER=groq          # or gemini, mistral, openrouter
LLM_API_KEY=your-key-here
```

Restart the backend after changing `.env`.

## Milo's memory (Phase 4)

- `backend/app/memory_keeper.py`: after each message, decides what to remember, update or forget.
- `backend/app/memory_store.py`: the only code that reads or changes saved memories.
- `backend/app/models.py`: the database tables (profile and memories).
- `backend/app/db.py`: where memories are kept.

By default memories are saved in `backend/milo.db`, a file on this computer. It is personal data,
so git ignores it. Delete the file to start completely fresh.

### Optional: use Supabase instead

1. Create a free project at https://supabase.com
2. Click **Connect** at the top of the project and copy the **Session pooler** connection string.
3. Paste it into `backend/.env` as `DATABASE_URL`, changing the start from
   `postgresql://` to `postgresql+psycopg://`, and putting your database password in place of `[YOUR-PASSWORD]`.
4. Restart the backend. Milo creates its tables by itself. Memories in `milo.db` are not copied over.

## Live information (Phase 5)

- `backend/app/tools/`: one file per tool (weather, news, recipes, web search), plus `registry.py`,
  the list of tools Milo can choose from.
- `backend/app/thinking.py`: how Milo answers: decide whether to look something up, look it up (up to two
  rounds), then reply. A reply that only says "let me check" is sent back to be answered properly.
- `backend/app/holding.py`: what Milo says while a look-up takes a while ("Let me just check the weather for you").
  The delay is `HOLDING_AFTER_SECONDS` in `backend/.env` (default 3).
- The chat hides look-ups, links and memory notes. Switch them on under About me, "Show what Milo looked up and remembered".
- Weather: Open-Meteo, no key. Set your town on About me.
- News: BBC News feeds, no key. Milo adds topics that match your interests (football, technology, ...).
- Recipes: TheMealDB, no key.
- Web search: Tavily, needs a free key in `backend/.env` as `TAVILY_API_KEY` (from https://app.tavily.com).

## Planner and reminders (Phase 6)

- `backend/app/planner.py`: all the rules: dates like "Thursday", repeats, clashes, done per day, reminders.
- `backend/app/tools/diary.py`: Milo's diary tools (see, add, change, remove, tick off).
- `backend/app/routes/plans.py`: the addresses My day and the reminder pop-up use.
- `frontend/src/screens/MyDayScreen.tsx`, `components/PlanForm.tsx`, `components/ReminderBanner.tsx`.
- Plans with a time get a reminder before them: 15 minutes unless you choose another default on About me
  (or tell Milo "reminders should be 10 minutes before"). Each plan can also have its own.
- All plan times are local time. Milo converts times it finds on websites (often UK time) before adding them.
- Plans can have a place. For public events (a match, a concert) Milo looks up the date, time and place first.
  For personal plans it asks one short question about a missing time or place, or adds the plan without them.
- No duplicates: adding something that's already on that day (even spelled differently, like "Man Utd v Brentford")
  fills in the missing time or place of the existing plan instead of adding a second one.
- Plans with no time get a morning reminder (09:00 by default, changeable or off on About me) with a button,
  "Ask Milo for a good time", that opens the chat and asks Milo straight away.
- If Milo says it added or changed a plan but didn't, the backend catches it and makes it do it (or say so honestly). Reminders show on any screen while Milo
  is open. Spoken reminders come with voice (Phase 7); alerts with the app closed come with the phone app.

## Voice (Phase 7)

Milo is a voice assistant first: most people will only talk and listen.

- **Speaking:** Kokoro, a free, natural voice that runs on this computer (`backend/app/voice/speaker.py`).
  Download it once (about 350 MB) from the backend folder with the venv active: `python -m app.voice.get_voices`.
  Without it, the browser's own voice is used. Six voices to choose from on About me, with "Hear it".
- **Clear pronunciation:** before speaking, replies are rewritten the way people say them
  (`backend/app/voice/speech_text.py`): "16:00" becomes "four in the afternoon", "-2°C" "minus two degrees",
  "Man Utd v Brentford" "Manchester United versus Brentford"; links, emoji, lists and brackets are left out.
  Teach Milo a word in `backend/app/voice/say_as.txt` (for example `Uppsala = Oopsahla`).
- **Listening:** Whisper (large-v3-turbo) on Groq, free key in `backend/.env` as `GROQ_API_KEY`
  (not needed if `LLM_PROVIDER=groq`). Without a key, Chrome or Edge listen instead.
  Milo waits for a 1.6 second pause before deciding you've finished, learns the room's background noise,
  and ignores words Whisper "hears" in silence.
- **The conversation** (`frontend/src/voice/`): press the button and talk; Milo answers out loud and then
  listens for 7 seconds in case you reply. Tap while Milo talks to stop it. Hold-on lines and reminders are
  spoken too; answer a reminder with "okay", "later" or "done" (for plans with no time: "yes" to get a suggestion).
- Milo opens quietly: no welcome speech. Browsers only allow sound after a press, so sound switches on
  by itself at your first press or key (usually "Talk to Milo").
- Privacy: the recording is sent to Groq to be turned into words. Check Groq's data policy before real users.

## Milo starting conversations (Phase 8)

- `backend/app/proactive.py` decides, every minute while Milo is open and quiet (the first check is one
  minute after opening, so Milo never talks the moment you open it), whether there's something to say:
  1. a weather warning, 30 minutes to 3 hours before an outing (a plan with a place, or a word like walk, match,
     doctor), if the forecast says ice, snow, heavy rain, storms, strong wind or great heat;
  2. the morning check-in (default 09:00): greeting, how did you sleep, the weather, today's plans, a good time for
     plans with no time, and one headline you'd like. If Milo is opened later, it can still happen for 4 hours;
  3. a follow-up: the memory keeper notes things a friend would ask about later ("my back hurts" -> ask tomorrow);
  4. the evening chat (default 19:00): how was the day, and what's on tomorrow;
  5. after a long quiet spell (default 3 hours), a gentle offer of a chat with one idea that suits you.
- Each happens at most once a day (follow-ups once each; quiet-time chats at most twice), with at least
  20 minutes between things Milo brings up.
- **You decide when:** About me, "When Milo starts a chat": any time, only between two times (default 08:00 to 21:00),
  or only when you talk first. Or just tell Milo ("don't start chatting after 8"). Reminders for plans still come.
- A soft chime first, so Milo doesn't startle anyone, then Milo speaks and listens for your answer.
  With Milo's voice off, it shows as a "Milo says" card instead.
- About me also lists what Milo plans to ask about later, with "Don't ask".

## Accounts, Settings and safety (Phase 9)

- **Accounts** (`backend/app/users.py`, `backend/app/routes/account.py`, `frontend/src/auth/`):
  sign up and log in with a username (or email) and password. "Stay logged in on this device" keeps you
  logged in for 90 days (renewed with use); otherwise 12 hours, until the browser closes.
  Passwords are stored only as scrypt fingerprints; login keys only as fingerprints too.
  Every memory, plan, contact, follow-up and setting belongs to one account; nobody sees anyone else's.
  The first account made takes over what was saved before accounts existed.
  After 5 wrong passwords there's a short wait, longer each time.
- **Settings**: About me, Milo's voice, Hearing and eyesight (text size, extra contrast, captions, how long
  Milo waits while you speak), Contacts and emergency, Reminders, When Milo starts a chat, Account
  (log out, log out everywhere, change password, download your information, delete your account),
  Is everything working.
- **Medicine reminders**: tick "This is a medicine" when adding a plan (or tell Milo). Reminded at the time
  with Taken / Remind me in 10 minutes / OK, and asked "have you taken it?" 30 minutes later if not ticked.
  Answer by voice: "taken", "later", "skip it". Milo never advises on doses.
- **Contacts and help**: one-press call buttons on Home, a "Get help" button (emergency number and
  emergency contacts), and "Milo, call my daughter" shows a big call button. Milo never phones by itself.
- **Look** (Phase 9b, from the design sheet): a deep navy-teal background with glassy panels and bright mint;
  the sound-wave logo; Home with "Good afternoon, *name*.", a big mint "Talk to Milo" button, four quick tiles
  (weather, My day, Reminders, Health tips) and a cream band; Chat with a big round microphone and suggestion
  chips; My day with a weather card and a "Tip for you"; Settings with a side menu and the chosen section beside it.
  Phones get a bottom menu. Large bold text; every colour pair passes WCAG AA; "Extra contrast" still works.
- **Safety** (`backend/app/safety.py`): browser safety headers; a fair-use limit per account on AI replies,
  speech and listening (so nobody can use up your free AI allowance); login attempts limited per place;
  CORS only for the laptop app and the phone app (add your website in `FRONTEND_ORIGIN` when online).

## Ready for later: online and the phone app

- **Phone app (Capacitor)**: `frontend/capacitor.config.json` is ready (app id `com.milo.companion`).
  The app talks to the backend address in `VITE_API_URL` when it's built (empty = same address).
- **Website (Netlify)**: `frontend/netlify.toml` builds the app; put the backend's address in its /api redirect.
- **Backend online**: `backend/Dockerfile` runs it on any container host (about 1 GB memory for the voice);
  use an online database (`DATABASE_URL`), set `API_DOCS=false`, and add the website to `FRONTEND_ORIGIN`.

## Rules for this project

- Never commit `.env` files or `milo.db`. They hold secrets and personal data.
- `backend/voice-models/` is large and downloaded; it's ignored by git.
- Every new personal table gets a `user_id`, and every query filters by `users.user_id()`.
- Finish and test each phase before starting the next one.
