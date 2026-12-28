### feat(battleground): add the world tree and a demo to fly around it

The world of the battleground game is a tree of blocks. This change adds the tree, the rules that
draw it, and a 3D demo that takes the place of the moving square, on the web page and on the
desktop. The demo shows a dirt hill, a stone wall with a doorway, and a thin post. Dirt slopes at 45
degrees, and smooth stone stays square. Blocks are bigger farther away from the camera, and the O
key shows their outlines.

The drawing is split into sections, and a Bevy plugin draws a section again only when it changes. In
a browser, the plugin draws for 4 ms between two frames, so the picture does not stop. Tests draw
all 333 layouts of air, dirt, and smooth stone, and look for holes in the surface, also where small
blocks meet bigger ones.
