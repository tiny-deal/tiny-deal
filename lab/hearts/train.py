#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""
Train Hearts' network on positions made by the lab (lab.cc, `gen`): for every legal card, the points this hand if it is
played and the last network plays everyone on, in the true deal. The network learns those points, less than which card
is better than which matters most, so the loss is mostly on the differences between a position's cards.

  python3 -I lab/hearts/train.py --data /tmp/d/round1 [/tmp/d/round2 ...] --h 256 64 --secs 660 --out /tmp/n/round2

--data are the prefixes `gen` wrote. Writes <out>.f16.bin (HNT1, src/ai/hearts/engine.ts) and <out>.pt (to go on from
with --init). Needs torch and numpy; four CPU cores see about 100,000 positions a second.
"""
import argparse
import glob
import json
import struct
import time

import numpy as np
import torch
from torch import nn

INPUTS = 925

p = argparse.ArgumentParser()
p.add_argument('--data', nargs='+', required=True)
p.add_argument('--out', required=True)
p.add_argument('--h', type=int, nargs=2, default=[256, 64])
p.add_argument('--secs', type=float, default=600)
p.add_argument('--bs', type=int, default=8192)
p.add_argument('--lr', type=float, default=2e-3)
p.add_argument('--init')
p.add_argument('--about', default='')
a = p.parse_args()
torch.manual_seed(0)

# A record is 28 bytes (how many inputs; how many cards, and bit 4 for a pass; 13 cards; 13 points) and its inputs, u16 each.
idx, rec = [], []
for prefix in a.data:
    for f in sorted(glob.glob(prefix + '*.rec')):
        r = np.fromfile(f, dtype=np.uint8).reshape(-1, 28)
        i = np.fromfile(f[:-3] + 'idx', dtype=np.uint16)
        assert r[:, 0].astype(np.int64).sum() == len(i), f
        idx.append(i)
        rec.append(r)
idx, rec = np.concatenate(idx), np.concatenate(rec)
count = rec[:, 0].astype(np.int64)
start = np.concatenate([[0], np.cumsum(count)])
cards = (rec[:, 1] & 15).astype(np.int64)
order = np.random.default_rng(1).permutation(len(rec))
held = min(100_000, len(rec) // 20)
val, train = order[:held], order[held:]
print(f'{len(train)} positions, {held} held out', flush=True)


def batch(which):
    which = np.sort(which)
    n = count[which]
    offsets = np.concatenate([[0], np.cumsum(n)[:-1]])
    at = np.repeat(start[which] - offsets, n) + np.arange(n.sum())
    r = rec[which]
    legal = (np.arange(13)[None] < cards[which][:, None]).astype(np.float32)
    points = r[:, 15:28].astype(np.int8).astype(np.float32) / -26
    return [torch.from_numpy(x) for x in (idx[at].astype(np.int32), offsets.astype(np.int32), r[:, 2:15].astype(np.int64), points, legal)]


class Net(nn.Module):
    def __init__(self, h1, h2):
        super().__init__()
        self.e = nn.EmbeddingBag(INPUTS, h1, mode='sum')
        nn.init.normal_(self.e.weight, 0, 1 / np.sqrt(60))
        self.b = nn.Parameter(torch.zeros(h1))
        self.l = nn.Linear(h1, h2)
        self.o = nn.Linear(h2, 52)

    def forward(self, inputs, offsets, which):
        return self.o(torch.relu(self.l(torch.relu(self.e(inputs, offsets) + self.b)))).gather(1, which)


def losses(said, points, legal):
    n = legal.sum(1, keepdim=True)
    off = (said - points) * legal
    mean = off.sum(1, keepdim=True) / n
    return (((off - mean * legal) ** 2).sum(1) / n[:, 0]).mean(), (mean**2).mean()


net = Net(*a.h)
if a.init:
    net.load_state_dict(torch.load(a.init))
opt = torch.optim.AdamW(net.parameters(), lr=a.lr, weight_decay=1e-4)
rng = np.random.default_rng(2)
began, step = time.time(), 0
while (done := (time.time() - began) / a.secs) < 1:
    for g in opt.param_groups:
        g['lr'] = a.lr * min(1, done * 30 + 0.05) * (0.5 * (1 + np.cos(np.pi * done)) + 0.01)
    b = batch(train[rng.integers(0, len(train), a.bs)])
    differences, level = losses(net(*b[:3]), b[3], b[4])
    opt.zero_grad()
    (differences + 0.15 * level).backward()
    nn.utils.clip_grad_norm_(net.parameters(), 1.0)
    opt.step()
    step += 1
    if step % 1000 == 0:
        with torch.no_grad():
            v = [[x.item() * 676 for x in losses(net(*b[:3]), b[3], b[4])] for b in (batch(val[j : j + 20_000]) for j in range(0, held, 20_000))]
        print(f'{step} {time.time() - began:.0f}s held out: differences {np.mean([x[0] for x in v]):.4f}, level {np.mean([x[1] for x in v]):.3f}', flush=True)

torch.save(net.state_dict(), a.out + '.pt')
header = json.dumps({'format': 'f16', 'sizes': [INPUTS, *a.h, 52], 'description': a.about}).encode()
out = b'HNT1' + struct.pack('<I', len(header)) + header
out += b'\0' * (-len(out) % 4)
for t in (net.e.weight.T, net.b, net.l.weight, net.l.bias, net.o.weight, net.o.bias):
    out += t.detach().numpy().astype(np.float16).tobytes()
open(a.out + '.f16.bin', 'wb').write(out)
