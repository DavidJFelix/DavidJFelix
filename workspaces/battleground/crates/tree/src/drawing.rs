//! Draws one section of the tree.

use rustc_hash::FxHashMap;
use spade::InsertionError;

use crate::cube::{CENTER, Cube, Offset, Step};
pub use crate::flat::Triangle;
use crate::flat::{End, join_flat, outline_ends};
use crate::frame::Frame;
use crate::material::Material;
use crate::pieces::{STEPS, block_pieces};
use crate::section::Section;
use crate::shape::{Drawn, Seen, Surroundings};
use crate::tree::{Node, OCTANTS, Tree, block_size, child_low};
use crate::vector::{Vector, plus, times};

/// A solid block that the drawing shows whole.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DrawnBlock {
    /// The low corner in meters.
    pub low: Vector,
    pub level: i8,
}

/// The surface of the tree in one section, and the solid blocks at the surface.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Drawing {
    /// The corners are in meters.
    pub triangles: Vec<Triangle>,
    pub blocks: Vec<DrawnBlock>,
}

/// Draws the surface of the tree in one section. Outside the tree there is only air.
///
/// The drawings of all the sections of one view fit together without holes.
///
/// # Errors
///
/// Returns an error when a position is too big to split a flat part into triangles.
pub fn draw(tree: &Tree, section: &Section) -> Result<Drawing, InsertionError> {
    let mut sketch = Sketch {
        frame: Frame::new(section),
        shapes: FxHashMap::default(),
        ends: Vec::new(),
        blocks: Vec::new(),
    };
    for x in Step::ALL {
        for y in Step::ALL {
            for z in Step::ALL {
                sketch.visit(&top_block(tree, &sketch.frame, [x, y, z]));
            }
        }
    }
    let triangles = join_flat(sketch.ends, sketch.frame.name())?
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
        blocks: sketch.blocks,
    })
}

// Positions count in these units, so that they are exact and two blocks agree on them.
const UNITS_PER_METER: f64 = STEPS * 2.0;

struct Sketch {
    frame: Frame,
    // Most blocks have the same shape as a block before them.
    shapes: FxHashMap<Surroundings, Vec<End>>,
    ends: Vec<([u64; 3], End)>,
    blocks: Vec<DrawnBlock>,
}

#[derive(Clone, Copy)]
struct Near<'tree> {
    node: &'tree Node,
    drawn: Drawn,
}

struct Block<'tree> {
    level: i8,
    size: f64,
    low: Vector,
    around: Cube<Near<'tree>>,
    around_parent: Cube<Material>,
    side_in_parent: [bool; 3],
}

impl Block<'_> {
    fn surroundings(&self) -> Surroundings {
        let around = self.around.map(|near| Seen {
            material: near.node.summary(),
            drawn: near.drawn,
        });
        if around.all(|seen| seen.drawn != Drawn::Bigger) {
            // Only a border with a bigger block uses the parent.
            Surroundings {
                around,
                around_parent: Cube::from_fn(|_| Material::Air),
                side_in_parent: [false; 3],
            }
        } else {
            Surroundings {
                around,
                around_parent: self.around_parent,
                side_in_parent: self.side_in_parent,
            }
        }
    }
}

impl Sketch {
    fn visit(&mut self, block: &Block<'_>) {
        let own = block.around.at(CENTER);
        let is_hidden = block
            .around
            .all(|near| near.node.is_filled() && near.node.summary() == own.node.summary());
        if is_hidden {
            return;
        }
        if own.drawn == Drawn::Smaller {
            let size = block.size / 2.0;
            for side in OCTANTS {
                if self.frame.touches(child_low(block.low, side, size), size) {
                    self.visit(&child_block(block, side, &self.frame));
                }
            }
            return;
        }
        self.add(block);
    }

    // The blocks around the section show where its flat parts must have corners.
    fn add(&mut self, block: &Block<'_>) {
        let section = self.frame.section_of(block.low, block.size);
        let center = plus(block.low, [block.size / 2.0; 3]).map(|place| place * UNITS_PER_METER);
        let ends = self
            .shapes
            .entry(block.surroundings())
            .or_insert_with_key(|surroundings| outline_ends(&block_pieces(surroundings)))
            .iter()
            .map(|end| end.scaled_and_moved(block.size, center));
        if section == self.frame.name() {
            self.ends.extend(ends.map(|end| (section, end)));
        } else {
            let is_near = |end: &End| {
                self.frame
                    .touches(end.place().map(|units| units / UNITS_PER_METER), 0.0)
            };
            self.ends
                .extend(ends.filter(is_near).map(|end| (section, end)));
            return;
        }
        let is_solid = |near: Near<'_>| near.node.summary() != Material::Air;
        if is_solid(block.around.at(CENTER)) && !block.around.all(is_solid) {
            self.blocks.push(DrawnBlock {
                low: block.low,
                level: block.level,
            });
        }
    }
}

fn top_block<'tree>(tree: &'tree Tree, frame: &Frame, offset: Offset) -> Block<'tree> {
    const AIR: &Node = &Node::AIR;
    let size = block_size(tree.level);
    let low = times(offset.map(Step::sign), [size; 3]);
    let [along_x, along_y, along_z] = frame.sections_along(low, size);
    Block {
        level: tree.level,
        size,
        low,
        around: Cube::from_fn(|step @ [x, y, z]| Near {
            node: if step == offset.map(Step::opposite) {
                &tree.top
            } else {
                AIR
            },
            drawn: frame.drawn_as(tree.level, [*along_x.at(x), *along_y.at(y), *along_z.at(z)]),
        }),
        around_parent: Cube::from_fn(|_| Material::Air),
        side_in_parent: [false; 3],
    }
}

fn child_block<'tree>(parent: &Block<'tree>, side: [bool; 3], frame: &Frame) -> Block<'tree> {
    let level = parent.level.saturating_sub(1);
    let width = parent.size / 2.0;
    let low = child_low(parent.low, side, width);
    let [side_x, side_y, side_z] = side;
    let [along_x, along_y, along_z] = frame.sections_along(low, width);
    let around = Cube::from_fn(|[x, y, z]| {
        let (parent_x, child_x) = parent_step_and_side(side_x, x);
        let (parent_y, child_y) = parent_step_and_side(side_y, y);
        let (parent_z, child_z) = parent_step_and_side(side_z, z);
        let near = parent.around.at([parent_x, parent_y, parent_z]);
        if near.drawn == Drawn::Smaller {
            Near {
                node: near.node.child([child_x, child_y, child_z]),
                drawn: frame.drawn_as(level, [*along_x.at(x), *along_y.at(y), *along_z.at(z)]),
            }
        } else {
            Near {
                drawn: Drawn::Bigger,
                ..near
            }
        }
    });
    Block {
        level,
        size: width,
        low,
        around,
        around_parent: parent.around.map(|near| near.node.summary()),
        side_in_parent: side,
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

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use super::{Drawing, draw};
    use crate::cube::{CORNERS, Step};
    use crate::material::Material::{self, Air, Dirt, SmoothStone};
    use crate::section::{View, sections};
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

    fn draw_all_sections(tree: &Tree, view: &View) -> Drawing {
        let drawings: Vec<Drawing> = sections(tree, view)
            .iter()
            .map(|section| draw(tree, section).unwrap_or_default())
            .collect();
        Drawing {
            triangles: drawings
                .iter()
                .flat_map(|drawing| drawing.triangles.iter().copied())
                .collect(),
            blocks: drawings
                .iter()
                .flat_map(|drawing| drawing.blocks.iter().copied())
                .collect(),
        }
    }

    fn draw_all_small(tree: &Tree, smallest: i8) -> Drawing {
        let view = View {
            eye: [0.0; 3],
            smallest,
            reach: 1e6,
            section_levels: 4,
        };
        draw_all_sections(tree, &view)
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
        const PLACES: [f64; 4] = [-7.0, 2.3, 8.0, 21.1];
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
            reach: 7.0,
            section_levels: 2,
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
            let drawing = draw_all_sections(&hill, &near_view(eye));
            assert_eq!(open_side_count(&drawing), 0, "the hill from {eye:?}");
        }
        for (eye, seed) in eyes().zip(1..) {
            let drawing = draw_all_sections(&random_world(seed), &near_view(eye));
            assert_eq!(
                open_side_count(&drawing),
                0,
                "random world {seed} from {eye:?}"
            );
        }
    }

    #[test]
    fn small_dirt_slopes_up_to_the_edge_of_a_big_block() {
        let ground = Tree::build(WORLD, &|[_, y, _]| if y < 3.0 { Dirt } else { Air });
        let drawing = draw_all_sections(&ground, &near_view([-10.0, 3.0, 8.0]));
        // The blocks are 1 m up to x = 8, and the 2 m blocks round the ground up to 4 m.
        assert_heights(
            &drawing,
            8.0,
            &[(6.0, 3.0), (7.0, 3.0), (7.5, 3.5), (8.0, 4.0), (10.0, 4.0)],
        );
    }

    #[test]
    fn small_stone_makes_an_upright_step_at_the_edge_of_a_big_block() {
        let ground = Tree::build(WORLD, &|[_, y, _]| if y < 3.0 { SmoothStone } else { Air });
        let drawing = draw_all_sections(&ground, &near_view([-10.0, 3.0, 8.0]));
        assert_heights(
            &drawing,
            8.0,
            &[(6.0, 3.0), (7.99, 3.0), (8.01, 4.0), (10.0, 4.0)],
        );
    }

    #[test]
    fn blocks_are_bigger_farther_away() {
        let mut views_with_two_sizes: usize = 0;
        for eye in eyes() {
            let view = near_view(eye);
            let drawing = draw_all_sections(&hill_world(), &view);
            let levels: BTreeSet<i8> = drawing.blocks.iter().map(|block| block.level).collect();
            assert!(!levels.is_empty(), "it shows blocks from {eye:?}");
            views_with_two_sizes = views_with_two_sizes.saturating_add(levels.len() / 2);
            for block in &drawing.blocks {
                let size = block_size(block.level);
                let farthest = CORNERS
                    .iter()
                    .map(|corner| {
                        let [x, y, z] =
                            corner.map(|step| if step == Step::High { size } else { 0.0 });
                        let [low_x, low_y, low_z] = block.low;
                        minus([low_x + x, low_y + y, low_z + z], eye)
                    })
                    .map(|corner| dot(corner, corner).sqrt())
                    .fold(0.0, f64::max);
                assert!(
                    block.level == view.smallest || farthest >= size * view.reach,
                    "{block:?} is too big for its distance from {eye:?}"
                );
                // A section is 4 blocks wide, and its parent is 8 of its blocks from side to side.
                assert!(
                    farthest < size * view.reach.mul_add(2.0, 8.0 * 3.0_f64.sqrt()),
                    "{block:?} is too small for its distance from {eye:?}"
                );
            }
        }
        assert!(
            views_with_two_sizes > 20,
            "only {views_with_two_sizes} views show a border"
        );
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
        let drawing = draw_all_sections(&post, &near_view([40.0, 0.0, 40.0]));
        assert!(
            highest_surface_at(&drawing, [0.5, 0.5]) >= 7.0,
            "at least as tall"
        );
    }
}
