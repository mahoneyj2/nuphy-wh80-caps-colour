# Choosing a colour

## The constraint

The patch must fit in the **existing 10 bytes**. It must not move or overwrite the following
instructions. Three 4-byte "load any value" instructions would need 12 bytes, so not every RGB
value can be expressed. The instruction forms used:

| Instruction | Size | Loads |
|---|---|---|
| `addi rd, zero, v` | 4 bytes | any `v` from 0 to 255 |
| `c.li rd, v` | 2 bytes | `v` from **0 to 31** (negative values are never used, to avoid relying on sign extension) |
| `c.mv rd, rs` | 2 bytes | a copy of a channel already set in the slot |
| `c.nop` | 2 bytes | padding (only if fewer than 10 bytes are needed) |

So a colour fits when **at least one channel is 0–31**, or **at least two channels are
equal**. When several encodings fit, the tools pick the one that changes the fewest bytes from
stock. Ties go to the register order closest to stock, then the lowest byte string. For
`#FF0000` this reproduces the exact hardware-tested bytes; for the stock colour it changes
nothing.

## Examples (V123)

| Colour | Fits | Slot |
|---|---|---|
| `#FF0000` red **(hardware-tested)** | yes | `addi a2,zero,0; addi a0,zero,255; c.li a1,0` |
| `#00FF00` green | yes | `addi a2,zero,0; addi a1,zero,255; c.li a0,0` |
| `#0000FF` blue | yes | `addi a2,zero,255; addi a1,zero,0; c.li a0,0` |
| `#FFFFFF` white | yes | `addi a2,zero,255; addi a1,zero,255; c.mv a0,a1` |
| `#FF8000` orange | yes | `addi a0,zero,255; addi a1,zero,128; c.li a2,0` |
| `#800000` dim red | yes | `addi a2,zero,0; addi a0,zero,128; c.li a1,0` |
| `#000000` off | yes | the Caps Lock bar goes dark (untested) |
| `#123456` | yes (R = 18 ≤ 31) | `…; c.li a0,18` |
| `#FF69B4` hot pink | **no** → nearest `#DA69DA` | |
| `#6495ED` cornflower | **no** → nearest `#7D7DED` | |

Run `python tools/patch_firmware.py colour "<colour>"` to see any colour's encoding. The browser
panel does the same check live.

Accepted input: `#RRGGBB`, `RRGGBB`, `#RGB`, `r,g,b`, `rgb(r,g,b)`, or a name: `red`, `green`,
`blue`, `white`, `yellow`, `magenta`, `cyan`, `orange`, `purple`, `pink`, `amber`, `lime`, `off`,
`stock`.

## Tested vs generated

Only `#FF0000` has been reported working on a real keyboard. Every other colour uses the same
instruction forms and passes the same independent checks, but it is a **new, untested
firmware image**. Both tools label it as such. If you install one, please report the result.
A colour is promoted to a `hardware_tested` preset only after a report. The preset records the
exact output SHA-256 that was installed.

## Things we don't know yet

- Whether the global light-bar brightness setting scales the Caps Lock colour.
- Whether the LEDs' colour response makes low values look as expected, e.g. whether `#100000`
  is visibly red.
- Whether `#000000` (off) has any side effect beyond a dark bar.
