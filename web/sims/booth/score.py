"""Score for the booth tour film: a quiet bed the whole way, a soft click at every camera cut and a conveyor-drive
whine under every line-speed change. Every time comes from film/timeline.json (written from script.js's SCRIPT).

    python <teardown>/run_sfx.py web/sims/booth/score.py
"""

import os

from sfx.score_kit import bed, chords, hz, motor
from sfx.synth import click

TIMELINE = "film/timeline.json"
OUT = os.path.join(os.environ.get("TEARDOWN_OUT", "teardown-out"), "booth-score.wav")
TARGET_LUFS = -14.0
SEED = 23

CHORDS = chords("Am9:A2 E3 G3 B3 C4/A1", "Fmaj7:F2 C3 E3 A3/F1", "Cmaj7:C3 E3 G3 B3/C2", "G6:G2 D3 E3 B3/G1")
MOTIF = [(0.5, hz("E5")), (1.5, hz("G5")), (2.5, hz("D5"))]


def score(mix, tl):
    dur = tl["duration"]
    left, right, low, drums = bed(dur, 88, CHORDS, MOTIF, motif_voice="epiano", kicks=(0, 2.5), snares=(), hats=8, swing=0.0, keys_vel=0.6, keys_lp=3200)
    mix.put_stereo(0, left, right, 0.11)
    mix.put(0, low, 0.11)
    mix.put(0, drums, 0.035)
    for t in tl["views"]:
        mix.put(t, click(2200, 0.025), 0.05)
    for t in tl["speed_changes"]:
        mix.put(t, motor(2.8, 150, 900, 9), 0.018)
