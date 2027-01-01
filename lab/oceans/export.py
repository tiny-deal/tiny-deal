# SPDX-License-Identifier: AGPL-3.0-or-later
"""The lab's weights as the app reads them (src/ai/oceans/brain.ts, BrainFile): 16-bit whole numbers and a scale for
each part of each network, in base64.

    python3 lab/oceans/export.py weights.bin src/ai/oceans/models/twos-wild.json "what they are"
"""
import base64
import json
import struct
import sys

import numpy as np

source, out, about = sys.argv[1:4]
raw = open(source, "rb").read()
sizes = struct.unpack("6i", raw[:24])
weights = np.frombuffer(raw[24:], np.float32)


def net(start, inputs, h1, h2):
    scales, data, at = [], b"", start
    for n in (inputs * h1, h1, h1 * h2, h2, h2, 1):
        part = weights[at : at + n]
        scale = float("%.8g" % (max(float(np.abs(part).max()), 1e-6) / 32767))
        scales.append(scale)
        data += np.clip(np.round(part / scale), -32767, 32767).astype("<i2").tobytes()
        at += n
    return dict(inputs=inputs, h1=h1, h2=h2, scales=scales, data=base64.b64encode(data).decode()), at


hands, at = net(0, *sizes[:3])
rows, at = net(at, *sizes[3:])
assert at == len(weights)
with open(out, "w") as f:
    f.write(json.dumps(dict(about=about, hands=hands, rows=rows), indent=1) + "\n")
