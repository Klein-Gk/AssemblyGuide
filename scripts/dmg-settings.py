# Layout of the Mac disk image, read by dmgbuild (see make-dmg.sh)
app = defines['app']
files = [app]
symlinks = {'Applications': '/Applications'}
background = defines['art']
format = 'UDZO'
window_rect = ((240, 180), (640, 428))
default_view = 'icon-view'
show_toolbar = show_status_bar = show_tab_view = show_pathbar = show_sidebar = False
icon_size = 112
text_size = 13
icon_locations = {'Assembly Guide.app': (170, 190), 'Applications': (470, 190)}
