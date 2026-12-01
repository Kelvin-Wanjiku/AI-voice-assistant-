"""Turns Milo's written reply into words that are easy to say and easy to hear.

Voices read exactly what they're given, so "16:00", "-2°C" or "Man Utd v Brentford" come out wrong or
robotic. This file rewrites them the way a person would say them ("four in the afternoon", "minus two
degrees", "Manchester United versus Brentford"), removes things that shouldn't be read out (links, emoji,
lists, brackets), and splits the text into sentences so Milo can start talking straight away.

To teach Milo how to say a word (a place name, say), add a line to say_as.txt next to this file.
"""

import re
from datetime import date
from pathlib import Path

# ---------------------------------------------------------------- numbers as words
ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
        "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"]
TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]
ORDINAL_FIXES = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth",
                 "nine": "ninth", "twelve": "twelfth"}
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December"]
MONTH_NUMBER = {m.lower(): i + 1 for i, m in enumerate(MONTHS)} | {m[:3].lower(): i + 1 for i, m in enumerate(MONTHS)}
MONTH_NUMBER["sept"] = 9
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def number_words(n: int) -> str:
    if n < 0:
        return "minus " + number_words(-n)
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("" if n % 10 == 0 else "-" + ONES[n % 10])
    if n < 1000:
        rest = n % 100
        return ONES[n // 100] + " hundred" + ("" if rest == 0 else " and " + number_words(rest))
    for size, name in ((10**9, "billion"), (10**6, "million"), (1000, "thousand")):
        if n >= size:
            rest = n % size
            joiner = "" if rest == 0 else (" and " if rest < 100 else " ")
            return number_words(n // size) + " " + name + joiner + ("" if rest == 0 else number_words(rest))
    return str(n)


def ordinal_words(n: int) -> str:
    words = number_words(n)
    head, sep, last = words.rpartition("-") if "-" in words.split(" ")[-1] else words.rpartition(" ")
    if last in ORDINAL_FIXES:
        last = ORDINAL_FIXES[last]
    elif last.endswith("y"):
        last = last[:-1] + "ieth"
    else:
        last += "th"
    return head + sep + last


def year_words(n: int) -> str:
    if 2000 <= n <= 2009:
        return number_words(n)
    if 1100 <= n <= 2099 and n % 100 != 0:
        low = n % 100
        return number_words(n // 100) + " " + ("oh " + ONES[low] if low < 10 else number_words(low))
    if 1100 <= n <= 1999:
        return number_words(n // 100) + " hundred"
    return number_words(n)


def decimal_words(text: str) -> str:
    whole, _, part = text.replace(",", ".").partition(".")
    out = number_words(int(whole or "0"))
    if part:
        out += " point " + " ".join(ONES[int(d)] for d in part)
    return out


# ---------------------------------------------------------------- times
def part_of_day(hour: int) -> str:
    if 5 <= hour < 12:
        return "in the morning"
    if 12 <= hour < 18:
        return "in the afternoon"
    if 18 <= hour < 22:
        return "in the evening"
    return "at night"


def time_words(hour: int, minute: int, with_part: bool = True) -> str:
    """16:30 -> "half past four in the afternoon"."""
    if minute == 0 and hour == 12:
        return "midday"
    if minute == 0 and hour in (0, 24):
        return "midnight"
    twelve = hour % 12 or 12
    nxt = (hour + 1) % 12 or 12
    if minute == 0:
        said = number_words(twelve) + (" o'clock" if not with_part else "")
    elif minute == 15:
        said = "quarter past " + number_words(twelve)
    elif minute == 30:
        said = "half past " + number_words(twelve)
    elif minute == 45:
        said = "quarter to " + number_words(nxt)
    elif minute % 5 == 0 and minute < 30:
        said = number_words(minute) + " past " + number_words(twelve)
    elif minute % 5 == 0:
        said = number_words(60 - minute) + " to " + number_words(nxt)
    else:
        said = number_words(twelve) + " " + ("oh " + ONES[minute] if minute < 10 else number_words(minute))
    if not with_part:
        return said
    return said + " " + part_of_day(hour % 24)


def _clock(match: re.Match) -> str:
    hour, minute = int(match.group("h")), int(match.group("m") or 0)
    ampm = (match.group("ampm") or "").lower().replace(".", "")
    if ampm == "pm" and hour < 12:
        hour += 12
    if ampm == "am" and hour == 12:
        hour = 0
    if hour > 24 or minute > 59:
        return match.group(0)
    return time_words(hour, minute)


# ---------------------------------------------------------------- dates
def _iso_date(match: re.Match) -> str:
    try:
        d = date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
    except ValueError:
        return match.group(0)
    return f"{WEEKDAYS[d.weekday()]} the {ordinal_words(d.day)} of {MONTHS[d.month - 1]}"


def _day_month(match: re.Match) -> str:
    day = int(match.group("d"))
    month = MONTHS[MONTH_NUMBER[match.group("mon").lower().rstrip(".")] - 1]
    year = match.group("y")
    return f"the {ordinal_words(day)} of {month}" + (f" {year_words(int(year))}" if year else "")


def _month_day(match: re.Match) -> str:
    day = int(match.group("d"))
    month = MONTHS[MONTH_NUMBER[match.group("mon").lower().rstrip(".")] - 1]
    year = match.group("y")
    return f"{month} the {ordinal_words(day)}" + (f", {year_words(int(year))}" if year else "")


# ---------------------------------------------------------------- words said differently
# Applied as whole words, case-sensitive unless written in lower case here.
SAY_AS_BUILT_IN = {
    "Man Utd": "Manchester United",
    "Man U": "Manchester United",
    "Man City": "Manchester City",
    "Utd": "United",
    "Dr": "Doctor",
    "Dr.": "Doctor",
    "Mr": "Mister",
    "Mr.": "Mister",
    "Mrs": "Missus",
    "Mrs.": "Missus",
    "Ms": "Miz",
    "Ms.": "Miz",
    "Prof.": "Professor",
    "e.g.": "for example",
    "i.e.": "that is",
    "etc.": "and so on",
    "etc": "and so on",
    "approx.": "about",
    "approx": "about",
    "vs.": "versus",
    "vs": "versus",
    "v.": "versus",
    "min": "minutes",
    "mins": "minutes",
    "hr": "hour",
    "hrs": "hours",
    "sec": "seconds",
    "secs": "seconds",
    "km/h": "kilometres an hour",
    "mph": "miles an hour",
    "m/s": "metres a second",
    "km": "kilometres",
    "mm": "millimetres",
    "cm": "centimetres",
    "kg": "kilos",
    "ml": "millilitres",
    "tsp": "teaspoon",
    "tbsp": "tablespoon",
    "St.": "Saint",
    "Ave": "Avenue",
    "Rd": "Road",
    "FC": "F C",
    "AM": "A M",
    "PM": "P M",
    "OK": "okay",
    "ok": "okay",
    "SEK": "kronor",
    "kr": "kronor",
    "UK": "U K",
    "USA": "U S A",
    "US": "U S",
    "UTC": "U T C",
    "TV": "T V",
    "GP": "G P",
    "NHS": "N H S",
}
SAY_AS_FILE = Path(__file__).with_name("say_as.txt")


def _load_say_as() -> dict[str, str]:
    """Your own extra words, from say_as.txt: one per line, like  Uppsala = Oopsahla"""
    extra = {}
    try:
        for line in SAY_AS_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                written, said = (part.strip() for part in line.split("=", 1))
                if written and said:
                    extra[written] = said
    except OSError:
        pass
    return extra


def _say_as_pattern(words: dict[str, str]) -> re.Pattern:
    keys = sorted(words, key=len, reverse=True)
    alternatives = "|".join(re.escape(k) for k in keys)
    return re.compile(rf"(?<![\w.])({alternatives})(?![\w])")


# ---------------------------------------------------------------- the clean-up
EMOJI = re.compile(
    "[\U0001F000-\U0001FAFF\U00002600-\U000027BF\U0001F900-\U0001F9FF\U00002B00-\U00002BFF️‍]"
)
URL = re.compile(r"(https?://\S+|www\.\S+)")
MD_LINK = re.compile(r"\[([^\]]+)\]\([^)]+\)")
CURRENCY = {"£": ("pound", "pounds", "pence"), "$": ("dollar", "dollars", "cents"), "€": ("euro", "euros", "cents")}
SCORE_WORDS = r"(?:won|lost|drew|beat|beating|score|scored|ended|finished|lead|leading|led|trail|trailing|result)"


def _money(match: re.Match) -> str:
    one, many, small = CURRENCY[match.group("cur")]
    whole = int(match.group("whole").replace(",", ""))
    cents = match.group("cents")
    said = f"{number_words(whole)} {one if whole == 1 else many}"
    if cents and int(cents):
        said += f" {number_words(int(cents.ljust(2, '0')))}" if whole else ""
        if not whole:
            said = f"{number_words(int(cents.ljust(2, '0')))} {small}"
    return said


def _temperature(match: re.Match) -> str:
    sign = match.group("sign")
    value = match.group("num")
    said = decimal_words(value) if any(c in value for c in ".,") else number_words(int(value))
    if sign in ("-", "−", "–"):
        said = "minus " + said
    return said + (" degree" if said == "one" else " degrees")


def _plain_number(match: re.Match) -> str:
    text = match.group(0)
    clean = text.replace(",", "") if re.fullmatch(r"\d{1,3}(,\d{3})+", text) else text
    if re.fullmatch(r"\d+", clean):
        n = int(clean)
        if len(text) == 4 and 1100 <= n <= 2099:
            return year_words(n)
        if len(clean) > 9:
            return " ".join(ONES[int(d)] for d in clean)  # long number: digit by digit
        return number_words(n)
    if re.fullmatch(r"\d+[.,]\d+", clean):
        return decimal_words(clean)
    return text


def speakable(text: str) -> str:
    """The whole reply, rewritten to be said out loud."""
    if not text:
        return ""
    t = text

    # Things that shouldn't be read out at all.
    t = MD_LINK.sub(r"\1", t)
    t = URL.sub("", t)
    t = EMOJI.sub("", t)
    t = re.sub(r"```.*?```", "", t, flags=re.S)
    t = re.sub(r"[*_`#>|~]+", "", t)
    t = re.sub(r"^\s*(?:[-•–]|\d+[.)])\s+", "", t, flags=re.M)  # list markers
    t = re.sub(r"\[[^\]]*\]", "", t)  # [bracketed notes]
    t = re.sub(r"\(\s*([^()]*?)\s*\)", r", \1,", t)  # (aside) -> , aside,

    # Dates
    t = re.sub(r"\b(\d{4})-(\d{2})-(\d{2})\b", _iso_date, t)
    mon = r"(?P<mon>Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?"
    t = re.sub(rf"\b(?:the\s+)?(?P<d>\d{{1,2}})(?:st|nd|rd|th)?(?:\s+of)?\s+{mon}(?:,?\s+(?P<y>\d{{4}}))?\b", _day_month, t, flags=re.I)
    t = re.sub(rf"\b{mon}\s+(?:the\s+)?(?P<d>\d{{1,2}})(?:st|nd|rd|th)?\b(?:,?\s+(?P<y>\d{{4}}))?", _month_day, t, flags=re.I)

    # Times: 16:00, 4pm, 4:30 p.m., 16.30 (only with a clear time word before it)
    t = re.sub(r"\b(?P<h>\d{1,2})(?::(?P<m>\d{2}))?\s*(?P<ampm>[ap](?:\.m\.|m))(?![a-z])", _clock, t, flags=re.I)
    t = re.sub(r"\b(?P<h>[01]?\d|2[0-4]):(?P<m>[0-5]\d)(?P<ampm>)\b", _clock, t)
    t = re.sub(r"\b(?P<at>at|from|until|till|by|before|after)\s+(?P<h>[01]?\d|2[0-3])\.(?P<m>[0-5]\d)\b",
               lambda m: m.group("at") + " " + _clock(m), t, flags=re.I)

    # Words said differently: your own list first, then the built-in one.
    words = SAY_AS_BUILT_IN | _load_say_as()
    t = _say_as_pattern(words).sub(lambda m: words[m.group(1)], t)

    t = re.sub(r"(?<=\w) v\.? (?=[A-Z])", " versus ", t)
    t = re.sub(r"\bNo\.\s*(?=\d)", "number ", t)
    t = re.sub(r"(\d)\s?g\b", r"\1 grams", t)

    # Temperatures, money, percentages
    t = re.sub(r"(?P<sign>[-−–])?(?P<num>\d+(?:[.,]\d+)?)\s*°\s*[CF]?(?![A-Za-z])", _temperature, t)
    t = re.sub(r"(?<![\w])(?P<sign>[-−–])(?P<num>\d+(?:[.,]\d+)?)\s+degrees?\b", lambda m: _temperature(m), t)
    t = re.sub(r"(?P<cur>[£$€])\s?(?P<whole>\d[\d,]*)(?:\.(?P<cents>\d{1,2}))?", _money, t)
    t = re.sub(r"(\d+(?:[.,]\d+)?)\s?%", lambda m: _plain_number(re.match(r".+", m.group(1))) + " percent", t)

    # Scores ("won 2-1") and ranges ("10-12 people")
    t = re.sub(rf"\b({SCORE_WORDS}\s+(?:\w+\s+)?)(\d{{1,2}})\s?[-–]\s?(\d{{1,2}})\b",
               lambda m: f"{m.group(1)}{number_words(int(m.group(2)))} to {number_words(int(m.group(3)))}", t, flags=re.I)
    t = re.sub(r"\b(\d{1,4})\s?[–-]\s?(\d{1,4})\b", lambda m: f"{m.group(1)} to {m.group(2)}", t)

    # Ordinals (1st, 22nd) and remaining numbers
    t = re.sub(r"\b(\d+)(st|nd|rd|th)\b", lambda m: ordinal_words(int(m.group(1))), t)
    t = re.sub(r"(?<![\w])-(\d+(?:[.,]\d+)?)\b", lambda m: "minus " + _plain_number(re.match(r".+", m.group(1))), t)
    t = re.sub(r"\b\d{1,3}(?:,\d{3})+\b|\b\d+(?:[.,]\d+)?\b", _plain_number, t)

    # Symbols
    t = t.replace("&", " and ").replace("+", " plus ").replace("=", " equals ").replace("@", " at ")
    t = re.sub(r"\s*/\s*", " or ", t)
    t = re.sub(r"\s*[—–]\s*", ", ", t)
    t = re.sub(r"\s+-\s+", ", ", t)
    t = t.replace(";", ",").replace(":", ",")
    t = re.sub(r'["“”«»]', "", t)

    # Tidy punctuation and spacing
    t = re.sub(r"\n{2,}", ". ", t)
    t = re.sub(r"\s*\n\s*", ". ", t)
    t = re.sub(r"\s+", " ", t)
    t = re.sub(r"\s+([,.!?])", r"\1", t)
    t = re.sub(r",\s*([,.!?])", r"\1", t)
    t = re.sub(r"([.!?])\s*\.", r"\1", t)
    t = re.sub(r"^\s*[,.]\s*", "", t)
    t = re.sub(r",(?=\S)", ", ", t)
    return t.strip()


SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9'\"])")
MAX_PIECE = 220
FIRST_PIECE = 70  # characters: short, so Milo starts talking quickly
# How long making a sentence takes compared with saying it. 0.6 is a slow laptop; most are faster.
MAKING_SPEED = 0.65


def _room_for_next(lengths: list[int], making_speed: float = MAKING_SPEED) -> int:
    """How long the next piece may be, so it's made before the pieces before it have finished playing.
    Pieces are made one after another, starting when the reply arrives; playing starts when the first is made."""
    if not lengths:
        return FIRST_PIECE
    played = sum(lengths)  # what will have been said by then
    made_before = making_speed * sum(lengths[1:])  # making time already used after the first was ready
    return max(60, min(MAX_PIECE, int((played - made_before) / making_speed)))


def _clauses(sentence: str) -> list[str]:
    """A sentence in natural parts: split after commas, where a speaker pauses anyway."""
    return [p for p in re.split(r"(?<=,)\s+", sentence) if p]


def _cut(text: str, limit: int) -> tuple[str, str]:
    """Split text at the last comma that fits the limit. Without one, keep the sentence whole (a short wait
    sounds better than a sentence broken in the middle), unless it's very long."""
    clauses = _clauses(text)
    head = ""
    for i, clause in enumerate(clauses):
        candidate = f"{head} {clause}".strip()
        if len(candidate) > limit and head:
            return head, " ".join(clauses[i:])
        head = candidate
    if len(text) <= MAX_PIECE:
        return text, ""
    cut = text.rfind(" ", 30, MAX_PIECE)
    if cut < 0:
        return text, ""
    return text[:cut], text[cut + 1:]


def sentences(text: str, making_speed: float = MAKING_SPEED) -> list[str]:
    """Speakable text split into pieces to say one after another. The first is short, so Milo starts talking
    quickly; later ones get longer, as there's more time to make them while the earlier ones play.
    Pieces break at full stops, or else at commas, so they still sound natural."""
    said = speakable(text)
    if not said:
        return []
    queue = [p.strip() for p in SENTENCE_END.split(said) if p.strip()]
    pieces: list[str] = []
    current = ""
    while queue:
        limit = _room_for_next([len(p) for p in pieces], making_speed)
        nxt = queue[0]
        joined = f"{current} {nxt}".strip()
        if len(joined) <= limit:
            current = joined
            queue.pop(0)
            continue
        if current:
            pieces.append(current)
            current = ""
            continue
        head, rest = _cut(nxt, limit)  # one sentence longer than the room: say it in parts
        pieces.append(head)
        queue[0] = rest
        if not rest:
            queue.pop(0)
    if current:
        pieces.append(current)
    return pieces
