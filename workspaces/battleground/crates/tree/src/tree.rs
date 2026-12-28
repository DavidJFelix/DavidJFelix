//! The tree: a node has a summary, and it can have 8 children.

use core::ops::Range;

use crate::material::{Material, vote};

/// One block of the world, at any size.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Node {
    summary: Material,
    children: Option<Box<[Self; 8]>>,
}

impl Node {
    pub(crate) const AIR: Self = Self::filled(Material::Air);

    /// A block with one material all through.
    #[must_use]
    pub const fn filled(material: Material) -> Self {
        Self {
            summary: material,
            children: None,
        }
    }

    /// A block made of 8 smaller blocks, in the order of [`octant`].
    ///
    /// Eight blocks that are filled with the same material become one filled block.
    #[must_use]
    pub fn split(children: [Self; 8]) -> Self {
        let ballots = children.each_ref().map(Self::summary);
        let summary = vote(ballots);
        let is_filled = children
            .iter()
            .all(|child| child.children.is_none() && child.summary == summary);
        if is_filled {
            Self::filled(summary)
        } else {
            Self {
                summary,
                children: Some(Box::new(children)),
            }
        }
    }

    /// The material that the block shows when it is drawn whole: the winner of its children's vote.
    #[must_use]
    pub const fn summary(&self) -> Material {
        self.summary
    }

    /// True when the block has one material all through.
    #[must_use]
    pub const fn is_filled(&self) -> bool {
        self.children.is_none()
    }

    // A part of a filled block is the same as the block.
    pub(crate) fn child(&self, side: [bool; 3]) -> &Self {
        self.children
            .as_ref()
            .and_then(|children| children.get(octant(side)))
            .unwrap_or(self)
    }
}

// Looks for one material in every place of a part of the world.
struct Search<'range> {
    material: Material,
    within: &'range Range<[f64; 3]>,
}

impl Search<'_> {
    fn is_true_for(&self, node: &Node, space: &Space) -> bool {
        if space.is_apart_from(self.within) {
            return true;
        }
        node.children
            .as_ref()
            .map_or(node.summary == self.material, |children| {
                OCTANTS
                    .iter()
                    .zip(children.iter())
                    .all(|(&side, child)| self.is_true_for(child, &space.half(side)))
            })
    }
}

struct Space {
    low: [f64; 3],
    size: f64,
}

impl Space {
    fn half(&self, side: [bool; 3]) -> Self {
        let half = self.size / 2.0;
        Self {
            low: child_low(self.low, side, half),
            size: half,
        }
    }

    fn is_apart_from(&self, other: &Range<[f64; 3]>) -> bool {
        let starts = self.low.iter().zip(&other.end);
        let ends = self.low.iter().zip(&other.start);
        starts.into_iter().any(|(&own, &end)| own >= end)
            || ends
                .into_iter()
                .any(|(&own, &start)| own + self.size <= start)
    }
}

/// The index of a child. A side is true for the high half of that axis (x, y, z).
#[must_use]
pub fn octant([high_x, high_y, high_z]: [bool; 3]) -> usize {
    usize::from(high_x) | (usize::from(high_y) << 1) | (usize::from(high_z) << 2)
}

/// The 8 children, as sides, in the order of [`octant`].
pub const OCTANTS: [[bool; 3]; 8] = [
    [false, false, false],
    [true, false, false],
    [false, true, false],
    [true, true, false],
    [false, false, true],
    [true, false, true],
    [false, true, true],
    [true, true, true],
];

/// The width in meters of a block at a level: 1 m at level 0, and double for each level up.
#[must_use]
pub fn block_size(level: i8) -> f64 {
    // A power of 2 as an `f64` is only its exponent, so this is much faster than `exp2`.
    const EXPONENT_OF_ONE: u64 = 1023;
    const EXPONENT_START: u32 = 52;
    f64::from_bits(EXPONENT_OF_ONE.saturating_add_signed(i64::from(level)) << EXPONENT_START)
}

/// A tree with the level of its top node. Each step down is one level less.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tree {
    pub level: i8,
    pub top: Node,
}

impl Tree {
    /// Builds a tree from the material at the center of each block of the smallest level.
    ///
    /// The center is in meters, and the tree starts at (0, 0, 0).
    #[must_use]
    pub fn build(levels: Levels, material_at: &impl Fn([f64; 3]) -> Material) -> Self {
        Self {
            level: levels.top,
            top: build_node(levels, [0.0; 3], material_at),
        }
    }

    // Outside the tree there is only air.
    pub(crate) fn has_one_material(&self, within: &Range<[f64; 3]>) -> bool {
        let space = Space {
            low: [0.0; 3],
            size: block_size(self.level),
        };
        let is_inside = within.start.iter().all(|&start| start >= 0.0)
            && within.end.iter().all(|&end| end <= space.size);
        let has_only = |material| Search { material, within }.is_true_for(&self.top, &space);
        has_only(Material::Air)
            || (is_inside && (has_only(Material::Dirt) || has_only(Material::SmoothStone)))
    }
}

/// The levels of the biggest and the smallest block of a tree.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Levels {
    pub top: i8,
    pub smallest: i8,
}

fn build_node(levels: Levels, low: [f64; 3], material_at: &impl Fn([f64; 3]) -> Material) -> Node {
    let half = block_size(levels.top) / 2.0;
    if levels.top <= levels.smallest {
        return Node::filled(material_at(low.map(|start| start + half)));
    }
    let below = Levels {
        top: levels.top.saturating_sub(1),
        ..levels
    };
    Node::split(OCTANTS.map(|side| build_node(below, child_low(low, side, half), material_at)))
}

pub(crate) fn child_low([x, y, z]: [f64; 3], side: [bool; 3], child_size: f64) -> [f64; 3] {
    let [step_x, step_y, step_z] = side.map(|is_high| if is_high { child_size } else { 0.0 });
    [x + step_x, y + step_y, z + step_z]
}

#[cfg(test)]
mod tests {
    use super::{Levels, Node, OCTANTS, Tree, block_size, octant};
    use crate::material::Material::{Air, Dirt, SmoothStone};

    #[test]
    fn a_level_up_doubles_the_block_and_a_level_down_halves_it() {
        for (level, size) in [
            (0, 1.0),
            (1, 2.0),
            (2, 4.0),
            (-1, 0.5),
            (-2, 0.25),
            (5, 32.0),
        ] {
            assert_eq!(
                block_size(level).total_cmp(&size),
                core::cmp::Ordering::Equal,
                "level {level}"
            );
        }
        for level in i8::MIN..i8::MAX {
            let ratio = block_size(level.saturating_add(1)) / block_size(level);
            assert!((ratio - 2.0).abs() < 1e-12, "above level {level}");
        }
    }

    #[test]
    fn the_octants_are_in_the_order_of_their_index() {
        for (index, side) in OCTANTS.into_iter().enumerate() {
            assert_eq!(octant(side), index, "{side:?}");
        }
    }

    #[test]
    fn eight_blocks_filled_with_one_material_become_one_block() {
        let block = Node::split([const { Node::filled(Dirt) }; 8]);
        assert_eq!(block, Node::filled(Dirt), "one filled block");
    }

    #[test]
    fn a_mixed_block_keeps_its_children_and_has_the_summary_of_the_vote() {
        let block =
            Node::split([Dirt, Dirt, Dirt, Air, Air, Air, Air, SmoothStone].map(Node::filled));
        assert!(!block.is_filled(), "it keeps its children");
        assert_eq!(block.summary(), Dirt, "3 dirt, 1 stone, 4 air");
        let last = block.child([true, true, true]);
        assert_eq!(last.summary(), SmoothStone, "the last child");
    }

    #[test]
    fn a_split_block_with_the_same_summaries_does_not_become_filled() {
        let mostly_dirt =
            Node::split([Dirt, Dirt, Dirt, Dirt, Air, Air, Air, Air].map(Node::filled));
        let block = Node::split(core::array::from_fn(|_| mostly_dirt.clone()));
        assert!(!block.is_filled(), "there is air inside");
        assert_eq!(block.summary(), Dirt, "summary");
    }

    #[test]
    fn a_tree_asks_for_the_material_at_the_center_of_its_smallest_blocks() {
        let levels = Levels {
            top: 1,
            smallest: -2,
        };
        let is_center = |place: f64| ((place / 0.25) % 1.0 - 0.5).abs() < 1e-12;
        let tree = Tree::build(levels, &|place| {
            if place.into_iter().all(is_center) {
                Dirt
            } else {
                Air
            }
        });
        assert_eq!(tree.top, Node::filled(Dirt), "every place is a center");
        assert_eq!(tree.level, 1, "the level of the top");
    }

    #[test]
    fn one_small_stone_block_reaches_the_top_summary() {
        let levels = Levels {
            top: 3,
            smallest: -1,
        };
        let tree = Tree::build(levels, &|place| {
            if place.into_iter().all(|start| start < 0.5) {
                SmoothStone
            } else {
                Air
            }
        });
        assert_eq!(tree.top.summary(), SmoothStone, "nothing solid vanishes");
    }
}
