#!/usr/bin/env python3
"""Generate storage optimization benchmark PNG charts from measured CSV results."""

import csv
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
RESULTS_DIR = ROOT / ".benchmark" / "storage-optimization" / "results"
GRAPHS_DIR = ROOT / ".benchmark" / "storage-optimization" / "graphs"
GRAPHS_DIR.mkdir(parents=True, exist_ok=True)

WIDTH, HEIGHT = 1100, 620
BG = (250, 251, 253)
TEXT = (24, 34, 48)
MUTED = (95, 108, 126)
GRID = (224, 230, 238)
AXIS = (140, 152, 168)

COLORS = {
    "current_plain": (91, 157, 187),      # Teal Blue
    "current_min": (39, 87, 107),         # Deep Slate
    "new_plain": (102, 168, 139),         # Soft Mint
    "new_min": (46, 125, 92),             # Forest Mint
    "current_ms": (200, 110, 110),        # Muted Coral
    "new_ms": (102, 168, 139),            # Soft Mint
}


def load_font(size: int, bold: bool = False):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        str(ROOT / "api" / "fonts" / ("LiberationSans-Bold.ttf" if bold else "LiberationSans-Regular.ttf")),
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def nice_max(val: float) -> float:
    if val <= 0:
        return 1.0
    exp = math.floor(math.log10(val))
    frac = val / (10 ** exp)
    if frac <= 1:
        nice = 1
    elif frac <= 2:
        nice = 2
    elif frac <= 5:
        nice = 5
    else:
        nice = 10
    return nice * (10 ** exp)


def draw_grouped_bar_chart(
    filename: str,
    title: str,
    y_label: str,
    categories: list[str],
    series: list[tuple[str, list[float], tuple[int, int, int]]],
    y_max: float | None = None,
    unit_fmt: str = "{:.1f}",
):
    img = Image.new("RGB", (WIDTH, HEIGHT), BG)
    draw = ImageDraw.Draw(img)

    title_font = load_font(22, bold=True)
    label_font = load_font(14, bold=True)
    tick_font = load_font(12)
    val_font = load_font(11, bold=True)

    # Title
    draw.text((WIDTH // 2, 32), title, fill=TEXT, font=title_font, anchor="mm")

    # Legend
    legend_y = 66
    total_w = 0
    item_widths = []
    for name, _, _ in series:
        bbox = draw.textbbox((0, 0), name, font=tick_font)
        w = 18 + 6 + (bbox[2] - bbox[0]) + 24
        item_widths.append(w)
        total_w += w
    lx = (WIDTH - total_w + 24) // 2
    for (name, _, color), w in zip(series, item_widths):
        draw.rectangle([lx, legend_y - 6, lx + 14, legend_y + 8], fill=color)
        draw.text((lx + 20, legend_y + 1), name, fill=TEXT, font=tick_font, anchor="lm")
        lx += w

    # Plot bounds
    left, right, top, bottom = 100, WIDTH - 48, 108, HEIGHT - 78
    plot_w = right - left
    plot_h = bottom - top

    raw_max = max((v for _, vals, _ in series for v in vals), default=1.0)
    ymax = y_max if y_max is not None else nice_max(raw_max * 1.12)

    # Grid & Y ticks
    ticks = 5
    for i in range(ticks + 1):
        val = (ymax / ticks) * i
        y = bottom - (i / ticks) * plot_h
        draw.line([(left, y), (right, y)], fill=AXIS if i == 0 else GRID, width=2 if i == 0 else 1)
        draw.text((left - 12, y), unit_fmt.format(val), fill=MUTED, font=tick_font, anchor="rm")
    draw.line([(left, top), (left, bottom)], fill=AXIS, width=2)

    # Y-axis label (vertical via rotated temp image)
    ylab_img = Image.new("RGBA", (300, 30), (0, 0, 0, 0))
    ylab_draw = ImageDraw.Draw(ylab_img)
    ylab_draw.text((150, 15), y_label, fill=TEXT, font=label_font, anchor="mm")
    rot = ylab_img.rotate(90, expand=True)
    img.paste(rot, (18, top + (plot_h - 300) // 2), rot)

    # Bars
    n_cats = len(categories)
    n_series = len(series)
    group_w = plot_w / n_cats
    bar_area = group_w * 0.72
    gap = 8
    bar_w = (bar_area - gap * (n_series - 1)) / n_series

    for ci, cat in enumerate(categories):
        gx = left + ci * group_w + (group_w - bar_area) / 2
        for si, (_, vals, color) in enumerate(series):
            val = vals[ci]
            bx0 = gx + si * (bar_w + gap)
            bx1 = bx0 + bar_w
            bh = (val / ymax) * plot_h if ymax > 0 else 0
            by0 = bottom - bh
            draw.rectangle([bx0, by0, bx1, bottom - 1], fill=color)
            draw.text(((bx0 + bx1) / 2, by0 - 6), unit_fmt.format(val), fill=TEXT, font=val_font, anchor="mb")
        draw.text((left + (ci + 0.5) * group_w, bottom + 22), cat, fill=TEXT, font=label_font, anchor="mm")

    img.save(GRAPHS_DIR / filename, "PNG")


def read_csv(name: str) -> list[dict[str, str]]:
    with (RESULTS_DIR / name).open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def main():
    size_rows = read_csv("json-size.csv")
    load_rows = read_csv("loading-summary.csv")
    projects = ["Project-1", "Project-2", "Project-3"]

    def size_kib(phase: str, field: str) -> list[float]:
        by_proj = {r["project"]: float(r[field]) / 1024.0 for r in size_rows if r["phase"] == phase}
        return [by_proj.get(p, 0.0) for p in projects]

    cp = size_kib("current", "plainBytes")
    cm = size_kib("current", "minifiedBytes")
    np_ = size_kib("new", "plainBytes")
    nm = size_kib("new", "minifiedBytes")

    shared_ymax = nice_max(max(cp + cm + np_ + nm) * 1.12)

    draw_grouped_bar_chart(
        "current-json-size.png",
        "Current Implementation JSON Size",
        "JSON size (KiB)",
        projects,
        [
            ("Current plain JSON", cp, COLORS["current_plain"]),
            ("Current minified JSON", cm, COLORS["current_min"]),
        ],
        y_max=shared_ymax,
    )
    draw_grouped_bar_chart(
        "new-json-size.png",
        "New Implementation JSON Size",
        "JSON size (KiB)",
        projects,
        [
            ("New plain JSON", np_, COLORS["new_plain"]),
            ("New minified JSON", nm, COLORS["new_min"]),
        ],
        y_max=shared_ymax,
    )
    draw_grouped_bar_chart(
        "json-size-comparison.png",
        "JSON Size Comparison — Current vs New Implementation",
        "JSON size (KiB)",
        projects,
        [
            ("Current plain", cp, COLORS["current_plain"]),
            ("New plain", np_, COLORS["new_plain"]),
            ("Current minified", cm, COLORS["current_min"]),
            ("New minified", nm, COLORS["new_min"]),
        ],
        y_max=shared_ymax,
    )

    for repr_name, label, fname in [
        ("actual", "Actual Format", "loading-speed-actual.png"),
        ("plain", "Plain JSON", "loading-speed-plain.png"),
        ("minified", "Minified JSON", "loading-speed-minified.png"),
    ]:
        def load_med(phase: str) -> list[float]:
            by_proj = {
                r["project"]: float(r["median"])
                for r in load_rows
                if r["phase"] == phase and r["representation"] == repr_name
            }
            return [by_proj.get(p, 0.0) for p in projects]

        c_vals = load_med("current")
        n_vals = load_med("new")
        draw_grouped_bar_chart(
            fname,
            f"Parse + Decode + Normalize Speed ({label}, median ms)",
            "Time (ms)",
            projects,
            [
                ("Current median (ms)", c_vals, COLORS["current_ms"]),
                ("New median (ms)", n_vals, COLORS["new_ms"]),
            ],
            unit_fmt="{:.2f}",
        )

    print(f"Generated graphs in {GRAPHS_DIR}")


if __name__ == "__main__":
    main()
