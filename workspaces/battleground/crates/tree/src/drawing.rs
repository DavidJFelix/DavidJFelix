//! Draws the tree: small blocks close to the eye, and bigger blocks farther away.

use spade::InsertionError;

use crate::cube::{CENTER, Cube, Offset, Step};
pub use crate::flat::Triangle;
use crate::flat::join_flat;
use crate::material::Material;
use crate::pieces::{Piece, UNITS_PER_METER, block_pieces};
use crate::shape::{Drawn, Seen, Surroundings};
use crate::tree::{Node, OCTANTS, Tree, block_size, child_low};
use crate::vector::{Vector, dot};

/// Where the drawing is seen from, and how much detail it has.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct View {
    /// The place of the eye in meters.
    pub eye: Vector,
    /// The level of the smallest blocks to draw.
    pub smallest: i8,
    /// The drawing shows a block whole when it is this many times its own width away, or more.
    ///
    /// Below 2, the drawing uses 2, so that blocks that touch are at most 1 level apart.
    pub reach: f64,
}

/// A solid block that the drawing shows whole.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DrawnBlock {
    /// The low corner in meters.
    pub low: Vector,
    pub level: i8,
}

/// The surface of the tree, and the solid blocks at the surface.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Drawing {
    /// The corners are in meters.
    pub triangles: Vec<Triangle>,
    pub blocks: Vec<DrawnBlock>,
}

/// Draws the surface of the tree for one view. Outside the tree there is only air.
///
/// # Errors
///
/// Returns an error when a position is too big to split a flat part into triangles.
pub fn draw(tree: &Tree, view: &View) -> Result<Drawing, InsertionError> {
    let mut found = Found::default();
    // Dirt also slopes into the air blocks around the tree.
    for x in Step::ALL {
        for y in Step::ALL {
            for z in Step::ALL {
                visit(&top_block(tree, view, [x, y, z]), view, &mut found);
            }
        }
    }
    let triangles = join_flat(&found.pieces)?
        .into_iter()
        .map(|triangle| Triangle {
            corners: triangle
                .corners
                .map(|corner| corner.map(|units| units / UNITS_PER_METER)),
            ..triangle
        })
        .collect();
    Ok(Drawing {
        triangles,
        blocks: found.blocks,
    })
}

#[derive(Default)]
struct Found {
    pieces: Vec<Piece>,
    blocks: Vec<DrawnBlock>,
}

struct Block<'tree> {
    level: i8,
    low: Vector,
    surroundings: Surroundings<'tree>,
}

fn visit(block: &Block<'_>, view: &View, found: &mut Found) {
    let around = &block.surroundings.around;
    let own = around.at(CENTER);
    let is_hidden =
        around.all(|seen| seen.node.is_filled() && seen.node.summary() == own.node.summary());
    if is_hidden {
        return;
    }
    if own.drawn == Drawn::Smaller {
        for side in OCTANTS {
            visit(&child_block(block, side, view), view, found);
        }
        return;
    }
    found
        .pieces
        .extend(block_pieces(&block.surroundings, block.level, block.low));
    let is_shown = own.node.summary() != Material::Air
        && !around.all(|seen| seen.node.summary() != Material::Air);
    if is_shown {
        found.blocks.push(DrawnBlock {
            low: block.low,
            level: block.level,
        });
    }
}

fn top_block<'tree>(tree: &'tree Tree, view: &View, offset: Offset) -> Block<'tree> {
    const AIR: &Node = &Node::AIR;
    let size = block_size(tree.level);
    let low = moved([0.0; 3], offset, size);
    let around = Cube::from_fn(|step| Seen {
        node: if step == offset.map(Step::opposite) {
            &tree.top
        } else {
            AIR
        },
        drawn: drawn_as(view, tree.level, moved(low, step, size)),
    });
    Block {
        level: tree.level,
        low,
        surroundings: Surroundings {
            around,
            around_parent: Cube::from_fn(|_| Material::Air),
            side_in_parent: [false; 3],
        },
    }
}

fn child_block<'tree>(parent: &Block<'tree>, side: [bool; 3], view: &View) -> Block<'tree> {
    let level = parent.level.saturating_sub(1);
    let width = block_size(level);
    let low = child_low(parent.low, side, width);
    let parent_around = &parent.surroundings.around;
    let [side_x, side_y, side_z] = side;
    let around = Cube::from_fn(|step| {
        let [x, y, z] = step;
        let (parent_x, child_x) = parent_step_and_side(side_x, x);
        let (parent_y, child_y) = parent_step_and_side(side_y, y);
        let (parent_z, child_z) = parent_step_and_side(side_z, z);
        let seen = parent_around.at([parent_x, parent_y, parent_z]);
        if seen.drawn == Drawn::Smaller {
            Seen {
                node: seen.node.child([child_x, child_y, child_z]),
                drawn: drawn_as(view, level, moved(low, step, width)),
            }
        } else {
            Seen {
                drawn: Drawn::Bigger,
                ..seen
            }
        }
    });
    Block {
        level,
        low,
        surroundings: Surroundings {
            around,
            around_parent: parent_around.map(|seen| seen.node.summary()),
            side_in_parent: side,
        },
    }
}

const fn parent_step_and_side(is_high: bool, step: Step) -> (Step, bool) {
    match (is_high, step) {
        (false, Step::Low) => (Step::Low, true),
        (false, Step::Middle) | (true, Step::Low) => (Step::Middle, false),
        (false, Step::High) | (true, Step::Middle) => (Step::Middle, true),
        (true, Step::High) => (Step::High, false),
    }
}

fn moved([x, y, z]: Vector, offset: Offset, size: f64) -> Vector {
    let [step_x, step_y, step_z] = offset.map(Step::sign);
    [
        size.mul_add(step_x, x),
        size.mul_add(step_y, y),
        size.mul_add(step_z, z),
    ]
}

fn drawn_as(view: &View, level: i8, low: Vector) -> Drawn {
    let size = block_size(level);
    let limit = size * view.reach.max(2.0);
    let [eye_x, eye_y, eye_z] = view.eye;
    let [low_x, low_y, low_z] = low;
    let gap = |eye: f64, start: f64| (start - eye).max(eye - (start + size)).max(0.0);
    let gaps = [gap(eye_x, low_x), gap(eye_y, low_y), gap(eye_z, low_z)];
    if level > view.smallest && dot(gaps, gaps) < limit * limit {
        Drawn::Smaller
    } else {
        Drawn::Same
    }
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use super::{Drawing, View, draw};
    use crate::cube::{CORNERS, Step};
    use crate::material::Material::{self, Air, Dirt, SmoothStone};
    use crate::tree::{Levels, Node, Tree, block_size};
    use crate::vector::{Vector, cross, dot, doubled_area, key, minus};

    const MATERIALS: [Material; 3] = [Air, Dirt, SmoothStone];

    // 8 blocks of 1 m, in the order of the tree's children.
    type Layout = [Material; 8];

    fn all_layouts() -> impl Iterator<Item = Layout> {
        let halves: Vec<[Material; 4]> = MATERIALS
            .iter()
            .flat_map(|&first| MATERIALS.map(|second| [first, second]))
            .flat_map(|[first, second]| {
                MATERIALS
                    .iter()
                    .flat_map(move |&third| MATERIALS.map(|last| [first, second, third, last]))
            })
            .collect();
        halves
            .clone()
            .into_iter()
            .flat_map(move |[first, second, third, fourth]| {
                halves
                    .clone()
                    .into_iter()
                    .map(move |[fifth, sixth, seventh, eighth]| {
                        [first, second, third, fourth, fifth, sixth, seventh, eighth]
                    })
            })
    }

    // Each turn has the old place of each of the 8 blocks.
    fn turns() -> Vec<[usize; 8]> {
        const QUARTER_AROUND_X: [usize; 8] = [2, 3, 6, 7, 0, 1, 4, 5];
        const QUARTER_AROUND_Y: [usize; 8] = [4, 0, 6, 2, 5, 1, 7, 3];
        let mut found = BTreeSet::from([[0, 1, 2, 3, 4, 5, 6, 7]]);
        loop {
            let more: Vec<[usize; 8]> = found
                .iter()
                .flat_map(|&turn| {
                    [QUARTER_AROUND_X, QUARTER_AROUND_Y].map(|quarter| turned(turn, quarter))
                })
                .collect();
            let count = found.len();
            found.extend(more);
            if found.len() == count {
                return found.into_iter().collect();
            }
        }
    }

    fn turned<T: Copy + Default>(blocks: [T; 8], turn: [usize; 8]) -> [T; 8] {
        turn.map(|place| blocks.get(place).copied().unwrap_or_default())
    }

    fn layouts_that_differ_after_every_turn() -> Vec<Layout> {
        let turns = turns();
        all_layouts()
            .filter(|&layout| turns.iter().all(|&turn| layout <= turned(layout, turn)))
            .collect()
    }

    fn draw_all_small(tree: &Tree, smallest: i8) -> Drawing {
        let view = View {
            eye: [0.0; 3],
            smallest,
            reach: 1e6,
        };
        draw(tree, &view).unwrap_or_default()
    }

    fn draw_layout(layout: Layout) -> Drawing {
        let tree = Tree {
            level: 1,
            top: Node::split(layout.map(Node::filled)),
        };
        draw_all_small(&tree, 0)
    }

    // A side is open when no other triangle uses it in the opposite direction.
    fn open_side_count(drawing: &Drawing) -> usize {
        let mut balance: BTreeMap<_, i32> = BTreeMap::new();
        for triangle in &drawing.triangles {
            let [first, second, third] = triangle.corners.map(key);
            for (from, to) in [(first, second), (second, third), (third, first)] {
                let count = balance.entry((from.min(to), from.max(to))).or_default();
                *count = count.saturating_add(if from < to { 1 } else { -1 });
            }
        }
        balance.values().filter(|&&count| count != 0).count()
    }

    fn volume(drawing: &Drawing) -> f64 {
        drawing
            .triangles
            .iter()
            .map(|triangle| {
                let [first, second, third] = triangle.corners;
                dot(first, cross(second, third)) / 6.0
            })
            .sum()
    }

    fn surface_area(drawing: &Drawing) -> f64 {
        drawing
            .triangles
            .iter()
            .map(|triangle| {
                let doubled = doubled_area(&triangle.corners);
                dot(doubled, doubled).sqrt() / 2.0
            })
            .sum()
    }

    fn highest_surface_at(drawing: &Drawing, [x, z]: [f64; 2]) -> f64 {
        drawing
            .triangles
            .iter()
            .filter_map(|triangle| {
                let normal @ [_, up, _] = doubled_area(&triangle.corners);
                let [first, second, third] = triangle.corners;
                let above = |[_, y, _]: Vector| [x, y, z];
                let is_over = [(first, second), (second, third), (third, first)]
                    .into_iter()
                    .all(|(from, to)| {
                        let [_, turn, _] = cross(minus(to, from), minus(above(from), from));
                        turn >= 0.0
                    });
                let [_, floor, _] = first;
                let rise = dot(normal, minus(first, [x, floor, z])) / up;
                (up > 0.0 && is_over).then_some(floor + rise)
            })
            .fold(0.0, f64::max)
    }

    fn is_near(left: f64, right: f64) -> bool {
        (left - right).abs() < 1e-9
    }

    fn assert_heights(drawing: &Drawing, z: f64, expected: &[(f64, f64)]) {
        for &(x, height) in expected {
            let drawn = highest_surface_at(drawing, [x, z]);
            assert!(
                is_near(drawn, height),
                "at x = {x} the surface is at {drawn}, not {height}"
            );
        }
    }

    // 16 m wide, with blocks of 1 m.
    const WORLD: Levels = Levels {
        top: 4,
        smallest: 0,
    };

    fn random_number(seed: u64, place: Vector) -> u64 {
        key(place).into_iter().fold(seed, |number, part| {
            let next = (number ^ part).wrapping_mul(0x9E37_79B9_7F4A_7C15);
            next ^ (next >> 29)
        })
    }

    fn random_world(seed: u64) -> Tree {
        let air_share = random_number(seed, [1.0; 3]) % 100;
        let stone_share = random_number(seed, [2.0; 3]) % 100;
        Tree::build(WORLD, &|place| {
            if random_number(seed, place) % 100 < air_share {
                Air
            } else if random_number(!seed, place) % 100 < stone_share {
                SmoothStone
            } else {
                Dirt
            }
        })
    }

    fn hill_world() -> Tree {
        Tree::build(WORLD, &|[x, y, z]| {
            let is_wall = (6.0..7.0).contains(&x) && y < 9.0;
            if is_wall {
                SmoothStone
            } else if y < (x - 9.0).hypot(z - 8.0).mul_add(-0.6, 9.0) {
                Dirt
            } else {
                Air
            }
        })
    }

    fn eyes() -> impl Iterator<Item = Vector> {
        const PLACES: [f64; 4] = [-3.0, 2.3, 8.0, 15.1];
        PLACES.iter().flat_map(|&x| {
            PLACES
                .iter()
                .flat_map(move |&y| PLACES.iter().map(move |&z| [x, y, z]))
        })
    }

    fn near_view(eye: Vector) -> View {
        View {
            eye,
            smallest: WORLD.smallest,
            reach: 2.0,
        }
    }

    #[test]
    fn there_are_333_layouts_of_three_materials() {
        assert_eq!(turns().len(), 24, "the turns of a cube");
        assert_eq!(
            layouts_that_differ_after_every_turn().len(),
            333,
            "layouts that differ"
        );
    }

    #[test]
    fn a_missing_triangle_leaves_three_open_sides() {
        let mut drawing = draw_layout([Dirt; 8]);
        assert_eq!(open_side_count(&drawing), 0, "whole");
        assert!(drawing.triangles.pop().is_some(), "it has triangles");
        assert_eq!(open_side_count(&drawing), 3, "with one triangle taken away");
    }

    #[test]
    fn no_layout_has_a_hole() {
        for layout in layouts_that_differ_after_every_turn() {
            let drawing = draw_layout(layout);
            assert_eq!(open_side_count(&drawing), 0, "{layout:?}");
            assert_eq!(
                drawing.triangles.is_empty(),
                layout == [Air; 8],
                "only air draws nothing: {layout:?}"
            );
        }
    }

    #[test]
    fn a_turned_layout_has_the_same_shape() {
        let turns = turns();
        for layout in layouts_that_differ_after_every_turn() {
            let drawing = draw_layout(layout);
            for &turn in &turns {
                let other = draw_layout(turned(layout, turn));
                assert!(
                    is_near(volume(&drawing), volume(&other))
                        && is_near(surface_area(&drawing), surface_area(&other)),
                    "{layout:?} turned by {turn:?}"
                );
            }
        }
    }

    #[test]
    fn stone_stays_exactly_square() {
        for layout in layouts_that_differ_after_every_turn() {
            let drawing = draw_layout(layout);
            let stone = Drawing {
                triangles: drawing
                    .triangles
                    .into_iter()
                    .filter(|triangle| triangle.material == SmoothStone)
                    .collect(),
                ..Drawing::default()
            };
            for triangle in &stone.triangles {
                let zeros = doubled_area(&triangle.corners)
                    .into_iter()
                    .filter(|length| length.abs() <= 0.0)
                    .count();
                assert_eq!(zeros, 2, "a stone face is square to the axes: {layout:?}");
            }
            if !layout.contains(&Dirt) {
                let blocks = layout.iter().filter(|&&block| block == SmoothStone);
                let count = blocks.fold(0.0, |sum, _| sum + 1.0);
                assert!(is_near(volume(&stone), count), "whole blocks: {layout:?}");
            }
        }
    }

    #[test]
    fn a_dirt_drop_of_one_block_is_a_45_degree_slope_between_two_flat_parts() {
        let step = |[x, y, _]: Vector| {
            if y < 1.0 || (x < 2.0 && y < 2.0) {
                Dirt
            } else {
                Air
            }
        };
        let levels = Levels {
            top: 2,
            smallest: 0,
        };
        let drawing = draw_all_small(&Tree::build(levels, &step), 0);
        assert_heights(
            &drawing,
            2.0,
            &[
                (1.0, 2.0),
                (1.5, 2.0),
                (1.75, 1.75),
                (2.0, 1.5),
                (2.25, 1.25),
                (2.5, 1.0),
                (3.0, 1.0),
            ],
        );
    }

    #[test]
    fn dirt_slopes_onto_a_stone_wall() {
        let wall = |[x, y, _]: Vector| {
            if x < 2.0 {
                SmoothStone
            } else if y < 1.0 {
                Dirt
            } else {
                Air
            }
        };
        let levels = Levels {
            top: 2,
            smallest: 0,
        };
        let drawing = draw_all_small(&Tree::build(levels, &wall), 0);
        assert_heights(
            &drawing,
            2.0,
            &[(1.9, 4.0), (2.1, 1.4), (2.25, 1.25), (2.5, 1.0), (3.0, 1.0)],
        );
    }

    #[test]
    fn dirt_that_touches_at_an_edge_or_a_corner_does_not_join() {
        let one = draw_layout([Dirt, Air, Air, Air, Air, Air, Air, Air]);
        let at_an_edge = draw_layout([Dirt, Air, Air, Dirt, Air, Air, Air, Air]);
        let at_a_corner = draw_layout([Dirt, Air, Air, Air, Air, Air, Air, Dirt]);
        for (name, two) in [("edge", at_an_edge), ("corner", at_a_corner)] {
            assert!(
                is_near(volume(&two), 2.0 * volume(&one)),
                "two dirt blocks that touch at a {name}"
            );
        }
    }

    #[test]
    fn a_flat_part_of_many_blocks_is_two_triangles() {
        let stone = Tree::build(WORLD, &|[_, y, _]| if y < 3.0 { SmoothStone } else { Air });
        let drawing = draw_all_small(&stone, 0);
        assert_eq!(drawing.triangles.len(), 12, "6 sides of 2 triangles");
        assert!(is_near(volume(&drawing), 768.0), "16 by 16 by 3 blocks");
    }

    #[test]
    fn no_border_between_near_and_far_has_a_hole() {
        let hill = hill_world();
        for eye in eyes() {
            let drawing = draw(&hill, &near_view(eye));
            assert!(
                drawing.is_ok_and(|drawing| open_side_count(&drawing) == 0),
                "the hill from {eye:?}"
            );
        }
        for (eye, seed) in eyes().zip(1..) {
            let drawing = draw(&random_world(seed), &near_view(eye));
            assert!(
                drawing.is_ok_and(|drawing| open_side_count(&drawing) == 0),
                "random world {seed} from {eye:?}"
            );
        }
    }

    #[test]
    fn small_dirt_slopes_up_to_the_edge_of_a_big_block() {
        let ground = Tree::build(WORLD, &|[_, y, _]| if y < 3.0 { Dirt } else { Air });
        let drawing = draw(&ground, &near_view([0.0, 3.0, 8.0])).unwrap_or_default();
        // The blocks are 1 m up to x = 4, and the 2 m blocks round the ground up to 4 m.
        assert_heights(
            &drawing,
            8.0,
            &[(2.0, 3.0), (3.0, 3.0), (3.5, 3.5), (4.0, 4.0), (6.0, 4.0)],
        );
    }

    #[test]
    fn small_stone_makes_an_upright_step_at_the_edge_of_a_big_block() {
        let ground = Tree::build(WORLD, &|[_, y, _]| if y < 3.0 { SmoothStone } else { Air });
        let drawing = draw(&ground, &near_view([0.0, 3.0, 8.0])).unwrap_or_default();
        assert_heights(
            &drawing,
            8.0,
            &[(2.0, 3.0), (3.99, 3.0), (4.01, 4.0), (6.0, 4.0)],
        );
    }

    #[test]
    fn blocks_are_bigger_farther_away() {
        for eye in eyes() {
            let view = near_view(eye);
            let drawing = draw(&hill_world(), &view).unwrap_or_default();
            assert!(!drawing.blocks.is_empty(), "it shows blocks from {eye:?}");
            for block in &drawing.blocks {
                let size = block_size(block.level);
                let corners = CORNERS.map(|corner| {
                    let [x, y, z] = corner.map(|step| if step == Step::High { size } else { 0.0 });
                    let [low_x, low_y, low_z] = block.low;
                    minus([low_x + x, low_y + y, low_z + z], eye)
                });
                let farthest = corners
                    .iter()
                    .map(|&corner| dot(corner, corner).sqrt())
                    .fold(0.0, f64::max);
                assert!(
                    block.level == view.smallest || farthest >= size * view.reach,
                    "{block:?} is too big for its distance from {eye:?}"
                );
                assert!(
                    farthest < size * view.reach.mul_add(2.0, 4.0),
                    "{block:?} is too small for its distance from {eye:?}"
                );
            }
        }
    }

    #[test]
    fn a_thin_post_stays_visible_far_away() {
        let post = Tree::build(WORLD, &|[x, y, z]| {
            if x < 1.0 && z < 1.0 && y < 7.0 {
                SmoothStone
            } else {
                Air
            }
        });
        let drawing = draw(&post, &near_view([40.0, 0.0, 40.0])).unwrap_or_default();
        assert!(
            highest_surface_at(&drawing, [0.5, 0.5]) >= 7.0,
            "at least as tall"
        );
    }
}
