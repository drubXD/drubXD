from PIL import Image, ImageDraw

for action in ("Launch", "Stop"):
    icon = Image.new("RGBA", (256, 256))
    g = ImageDraw.Draw(icon)
    g.rounded_rectangle((5, 5, 250, 250), 50, fill="#100f0e", outline="#5b5850", width=4)
    if action == "Launch":
        for i, h in enumerate([23, 57, 87, 40, 73, 43, 16]):
            x = 32 + i * 32
            for sign in [-1, 1]:
                a, b = sorted((128 + h * sign, 128 + (13 * sign if 2 <= i <= 4 else 0)))
                g.rounded_rectangle((x - 10, a, x + 10, b), 9, fill="#ff652c")
    else:
        g.rounded_rectangle((61, 61, 195, 195), 18, fill="#eeebe3")
        g.rounded_rectangle((86, 86, 170, 170), 8, fill="#100f0e")
    icon.save(f"docs/{action}.ico", sizes=[(v, v) for v in (16, 24, 32, 48, 64, 128, 256)])
