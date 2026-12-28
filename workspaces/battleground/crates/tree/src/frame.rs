use crate::cube::{Cube, Offset, Step, Three};
use crate::section::Section;
use crate::shape::Drawn;
use crate::tree::block_size;
use crate::vector::{Vector, key, plus};

// What the drawing of one section needs to know about the space around it.
#[derive(Debug)]
pub struct Frame {
    low: Vector,
    end: Vector,
    block_level: i8,
    width_in_blocks: f64,
    levels_around: Cube<i8>,
}

impl Frame {
    pub fn new(section: &Section) -> Self {
        let own = section.block_level();
        Self {
            low: section.low(),
            end: plus(section.low(), [section.size(); 3]),
            block_level: own,
            width_in_blocks: section.size() / block_size(own),
            levels_around: section.around().map(|drawn| match drawn {
                Drawn::Smaller => own.saturating_sub(1),
                Drawn::Same => own,
                Drawn::Bigger => own.saturating_add(1),
            }),
        }
    }

    pub fn name(&self) -> [u64; 3] {
        key(self.low)
    }

    pub fn touches(&self, low: Vector, size: f64) -> bool {
        let is_before_end = low.iter().zip(&self.end).all(|(start, end)| start <= end);
        let is_after_start = low
            .iter()
            .zip(&self.low)
            .all(|(start, own)| *start + size >= *own);
        is_before_end && is_after_start
    }

    // The name of the section that has this block.
    pub fn section_of(&self, low: Vector, block_size: f64) -> [u64; 3] {
        let width = block_size * self.width_in_blocks;
        key(low.map(|start| (start / width).floor() * width))
    }

    // For the 3 blocks beside each other along each axis: which section they are in.
    pub fn sections_along(&self, low: Vector, block_size: f64) -> [Three<Step>; 3] {
        let [x, y, z] = low;
        let [own_x, own_y, own_z] = self.low;
        let [end_x, end_y, end_z] = self.end;
        [(x, own_x, end_x), (y, own_y, end_y), (z, own_z, end_z)].map(|(middle, start, end)| {
            Three::from_fn(|step| {
                let offset = step.sign() * block_size;
                let place = middle + offset;
                if place < start {
                    Step::Low
                } else if place < end {
                    Step::Middle
                } else {
                    Step::High
                }
            })
        })
    }

    pub const fn drawn_as(&self, level: i8, section: Offset) -> Drawn {
        let is_big = level > self.block_level.saturating_add(1);
        if is_big || level > self.levels_around.at(section) {
            Drawn::Smaller
        } else {
            Drawn::Same
        }
    }
}
