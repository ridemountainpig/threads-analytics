# dmgbuild settings for the Threads Analytics disk image: a window with the
# app on the left, an Applications link on the right, and a background that
# points from one to the other. desktop/scripts/package-dmg.mjs runs dmgbuild
# with -D app=<path to the .app> and -D background=<path to background.png>;
# dmgbuild picks up background@2x.png next to it for Retina displays.
#
# The background is drawn from background.html at 640x524 (1x and 2x). The
# icon positions below are the centres of the two icons in that drawing, so
# move them together.

import os.path
import plistlib

application = defines["app"]  # noqa: F821 (dmgbuild provides defines)
app_name = os.path.basename(application)

# Compressed with LZFSE, which every macOS the app supports (11+) can read.
format = "ULFO"
filesystem = "HFS+"

files = [application]
symlinks = {"Applications": "/Applications"}

# The volume uses the app's own icon, so the mounted disk looks like the app.
with open(os.path.join(application, "Contents", "Info.plist"), "rb") as info:
    icon_file = plistlib.load(info).get("CFBundleIconFile")
if icon_file:
    if not icon_file.endswith(".icns"):
        icon_file += ".icns"
    icon_path = os.path.join(application, "Contents", "Resources", icon_file)
    if os.path.isfile(icon_path):
        icon = icon_path

background = defines["background"]  # noqa: F821

# Finder (macOS 26) keeps its toolbar, path bar and status bar in this
# window, about 124 points in all, so the window is that much taller than the
# 640x400 the artwork needs. Where they are hidden, the background's lower
# part fills the extra space.
window_rect = ((200, 120), (640, 524))
default_view = "icon-view"
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False

arrange_by = None
icon_size = 128
text_size = 13
label_pos = "bottom"
icon_locations = {
    app_name: (170, 180),
    "Applications": (470, 180),
}
