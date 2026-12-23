"""Asking FxTwitter again about tweets and accounts it answered gone.

FxTwitter answers "not found" for live tweets and accounts now and then, sometimes for every request over a few
minutes. A fetcher puts aside each answer "gone" for something not gone last time (or never fetched) and hands them
to ask_again() after its run, which records each one only once it is still gone in every round of asking again.
"""

from __future__ import annotations

import time
from typing import Callable

CONFIRM_WAIT = 60  # seconds between rounds of asking again
CONFIRM_ROUNDS = 3


def ask_again(fetch: Callable[[str], tuple], suspects: list[str], record: Callable[..., None], noun: str) -> None:
    """Fetch each suspect again, CONFIRM_ROUNDS times CONFIRM_WAIT apart, passing record() every answer that isn't
    gone, and the answers still gone in the last round. Answers are tuples of (key, ..., status, ...)."""
    for round_ in range(CONFIRM_ROUNDS):
        if not suspects:
            return
        print(f"Asking again about {len(suspects)} {noun} answered gone in {CONFIRM_WAIT} s...", flush=True)
        time.sleep(CONFIRM_WAIT)
        answers = [fetch(key) for key in suspects]
        suspects = [answer[0] for answer in answers if answer[2] == "gone"]
        for answer in answers:
            if answer[2] != "gone" or round_ == CONFIRM_ROUNDS - 1:
                record(*answer)
