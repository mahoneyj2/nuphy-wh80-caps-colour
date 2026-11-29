# Background: why this project exists

## The problem

On the NuPhy WH80, turning Caps Lock on switches the front light bar to a hard-coded, very
bright cyan/blue (`#0FE8FB`, RGB 15, 232, 251). The colour and brightness of that bar can
already be customised in NuPhyIO when Caps Lock is **off**. There is no setting for the colour
it uses when Caps Lock is **on**, and no way to dim or disable it. Several owners have
mentioned online that it is distracting, especially in a dark room.

## Asking NuPhy first

Before any reverse engineering, the original owner contacted NuPhy support in March 2026.
The exchange is summarised below. Names, email addresses and ticket numbers are removed. The
original message file is deliberately **not** in this repository.

**Owner's request (paraphrased):** Very happy with the WH80, but turning Caps Lock on changes
the front light to a very bright blue. Could NuPhy add a way in the software to disable or
adjust it? There is no toggle for it, and other owners have reported the same thing.

**NuPhy's reply (summarised):** The bright light is intentional: it is an important visual
indicator that Caps Lock is active. NuPhy said that "we do not have a software option to
adjust or disable this light" at that time. They invited feature suggestions through their
product feedback channel.

The colour was still not configurable in the latest firmware examined (V123, released
3 November 2026).

## The approach

The bar's colour is plainly a runtime value, because NuPhyIO can change it. So the Caps Lock
colour was very likely a constant in the firmware. Static analysis of the official V123 image
found it: three instructions load `(15, 232, 251)` into the RGB argument registers of the
routine that paints the 48 front-bar LEDs. That only happens on the path where the HID Caps
Lock LED bit is set. Replacing those 10 bytes changes the colour without changing anything
else. See [reverse-engineering.md](reverse-engineering.md).

The patch was installed once, through NuPhy's own web updater, and the owner reported that it
worked as intended. That single result is why this project exists, and also why it is
labelled **alpha**: one success is not broad testing.

## What this project is not

- It is not affiliated with, endorsed by or supported by NuPhy.
- It is not a criticism of NuPhy's design choice. Some people want a very visible Caps Lock
  warning. This simply gives owners a choice.
- It does not redistribute NuPhy firmware or website code. You download the official image
  from NuPhy; this project only describes and applies a 10-byte change to it.

If NuPhy adds an official setting for this, use that instead.
