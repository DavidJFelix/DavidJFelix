//! Splits the drawing into sections, so that a small move of the eye changes only a few of them.

use crate::cube::{CENTER, Cube, Offset, Step};
use crate::shape::Drawn;
use crate::tree::{OCTANTS, Tree, block_size};
use crate::vector::{Vector, dot, minus, plus, times};

/// Where the drawing is seen from, and how much detail it has.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct View {
    /// The place of the eye in meters.
    pub eye: Vector,
    /// The level of the smallest blocks to draw.
    pub smallest: i8,
    /// The drawing shows a block whole when its section is this many times the block's width away,
    /// or more.
    ///
    /// Below 1.75 times the width of a section in blocks, the drawing uses that number, so that
    /// blocks that touch are at most 1 level apart.
    pub reach: f64,
    /// A section is this many levels bigger than its blocks. Below 2, the drawing uses 2.
    pub section_levels: i8,
}

/// A cube of space in which the drawing shows all blocks at one size.
///
/// Two sections that are equal have the same drawing, as long as the tree does not change.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Section {
    cell: Cell,
    around: Cube<Drawn>,
}

impl Section {
    /// The low corner in meters.
    #[must_use]
    pub fn low(&self) -> Vector {
        self.cell.low()
    }

    /// The width in meters.
    #[must_use]
    pub fn size(&self) -> f64 {
        self.cell.size()
    }

    /// The level of the blocks in the section.
    #[must_use]
    pub const fn block_level(&self) -> i8 {
        self.cell.block_level
    }

    pub(crate) const fn around(&self) -> &Cube<Drawn> {
        &self.around
    }
}

/// The sections that together draw the surface of the tree for one view.
#[must_use]
pub fn sections(tree: &Tree, view: &View) -> Vec<Section> {
    // Dirt also slopes into the air blocks around the tree.
    let around_the_origin = OCTANTS.map(|side| side.map(|is_high| if is_high { 0 } else { -1 }));
    around_the_origin
        .into_iter()
        .flat_map(|place| {
            let cell = Cell {
                block_level: tree.level,
                levels: view.section_levels.max(2),
                place,
            };
            sections_in(tree, view, cell)
        })
        .collect()
}

fn sections_in(tree: &Tree, view: &View, cell: Cell) -> Vec<Section> {
    if cell.has_no_surface(tree) {
        return Vec::new();
    }
    if cell.is_split(view) {
        return OCTANTS
            .iter()
            .flat_map(|&side| sections_in(tree, view, cell.child(side)))
            .collect();
    }
    let is_top = cell.block_level == tree.level;
    let around = Cube::from_fn(|step| {
        let other = cell.beside(step);
        if step == CENTER {
            Drawn::Same
        } else if other.is_split(view) {
            Drawn::Smaller
        } else if is_top || other.parent().is_split(view) {
            Drawn::Same
        } else {
            Drawn::Bigger
        }
    });
    vec![Section { cell, around }]
}

// A cube on the grid of sections with blocks of one level. `place` counts in cells.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
struct Cell {
    block_level: i8,
    levels: i8,
    place: [i32; 3],
}

impl Cell {
    fn width_in_blocks(self) -> f64 {
        block_size(self.levels)
    }

    fn size(self) -> f64 {
        block_size(self.block_level) * self.width_in_blocks()
    }

    fn low(self) -> Vector {
        times(self.place.map(f64::from), [self.size(); 3])
    }

    fn child(self, side: [bool; 3]) -> Self {
        let [x, y, z] = self.place.map(|place| place.saturating_mul(2));
        let [side_x, side_y, side_z] = side.map(i32::from);
        Self {
            block_level: self.block_level.saturating_sub(1),
            place: [
                x.saturating_add(side_x),
                y.saturating_add(side_y),
                z.saturating_add(side_z),
            ],
            ..self
        }
    }

    fn parent(self) -> Self {
        Self {
            block_level: self.block_level.saturating_add(1),
            place: self.place.map(|place| place.div_euclid(2)),
            ..self
        }
    }

    fn beside(self, [x, y, z]: Offset) -> Self {
        let [own_x, own_y, own_z] = self.place;
        let moved = |place: i32, step| match step {
            Step::Low => place.saturating_sub(1),
            Step::Middle => place,
            Step::High => place.saturating_add(1),
        };
        Self {
            place: [moved(own_x, x), moved(own_y, y), moved(own_z, z)],
            ..self
        }
    }

    // A cell that touches a bigger cell is at least that cell's distance minus its own diagonal
    // away, so with a reach of the square root of 3 section widths, it is not split.
    fn is_split(self, view: &View) -> bool {
        const LEAST_REACH_IN_SECTIONS: f64 = 1.75;
        let reach = view
            .reach
            .max(LEAST_REACH_IN_SECTIONS * self.width_in_blocks());
        let limit = block_size(self.block_level) * reach;
        let size = self.size();
        let [x, y, z] = self.low();
        let [eye_x, eye_y, eye_z] = view.eye;
        let gap = |eye: f64, start: f64| (start - eye).max(eye - (start + size)).max(0.0);
        let gaps = [gap(eye_x, x), gap(eye_y, y), gap(eye_z, z)];
        self.block_level > view.smallest && dot(gaps, gaps) < limit * limit
    }

    fn has_no_surface(self, tree: &Tree) -> bool {
        // A block beside the cell can be 2 blocks wide.
        let margin = 2.0 * block_size(self.block_level);
        let low = self.low();
        let end = plus(low, [self.size() + margin; 3]);
        tree.has_one_material(&(minus(low, [margin; 3])..end))
    }
}
