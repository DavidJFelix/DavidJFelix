# Battleground tree

The world is a tree of blocks. This crate builds the tree and turns it into triangles. It has no
Bevy in it, so its tests run in seconds. `../tree-demo` shows it in 3D.

## The tree

- A node holds the material that it shows when it is drawn whole (its summary), and it can hold 8
  child nodes. Eight children filled with the same material become one filled node.
- The tree stores the level of its top node only. A block at level 0 is 1 m wide. Each level up
  doubles the width, and each level down halves it.
- The summary comes from a vote of the 8 children. Each child votes for its own material, with a
  weight for how much that material blocks the view: 0 for air, and 16 for dirt and smooth stone.
  Thus one solid child makes the node solid. Smooth stone wins an even split with dirt.

## The drawing

- Dirt slopes at 45 degrees where the ground drops by one block. Smooth stone stays square.
- The drawing shows a block whole when it is `reach` times its own width away from the eye, or more.
  Thus blocks are bigger farther away.
- Where small blocks touch a bigger block, the small side closes the hole. Dirt slopes across the
  last small block to the edge of the bigger block. Stone makes an upright step.
- One solid child makes a node solid, so bigger blocks make a hill a little higher. Thus the last
  small block on a hill can be steeper than 45 degrees.
- Flat parts that touch become one part, and each part has as few triangles as its outline allows.

| File          | What it does                                                            |
| ------------- | ----------------------------------------------------------------------- |
| `material.rs` | The materials and the vote                                              |
| `tree.rs`     | The nodes, the levels, and how a tree is built                          |
| `drawing.rs`  | Picks the size of each block, and holds the tests of the drawn surface  |
| `shape.rs`    | How much dirt there is at the 27 points of a block, and the border rule |
| `pieces.rs`   | Cuts the surface of one block from those 27 values                      |
| `flat.rs`     | Joins the flat parts and splits them into triangles                     |
