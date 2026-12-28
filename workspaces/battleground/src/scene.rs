use core::f64::consts::PI;
use core::ops::Range;

use battleground_tree::material::Material;
use battleground_tree::tree::{Levels, Tree};

// 32 m wide, with blocks of 25 cm.
pub const LEVELS: Levels = Levels {
    top: 5,
    smallest: -2,
};

const GROUND: f64 = 8.0;

struct StoneBox {
    x: Range<f64>,
    y: Range<f64>,
    z: Range<f64>,
}

impl StoneBox {
    fn contains(&self, [x, y, z]: [f64; 3]) -> bool {
        self.x.contains(&x) && self.y.contains(&y) && self.z.contains(&z)
    }
}

const WALL: StoneBox = StoneBox {
    x: 6.0..18.0,
    y: 7.0..11.0,
    z: 10.0..10.5,
};
const DOORWAY: StoneBox = StoneBox {
    x: 13.0..14.25,
    y: 8.0..10.25,
    z: 10.0..10.5,
};
const POST: StoneBox = StoneBox {
    x: 21.0..21.25,
    y: 7.0..11.5,
    z: 13.0..13.25,
};

#[must_use]
pub fn build() -> Tree {
    Tree::build(LEVELS, &material_at)
}

fn material_at(place: [f64; 3]) -> Material {
    let [x, y, z] = place;
    if POST.contains(place) || (WALL.contains(place) && !DOORWAY.contains(place)) {
        Material::SmoothStone
    } else if y < GROUND + hill_height(x, z) {
        Material::Dirt
    } else {
        Material::Air
    }
}

// Dirt falls until no drop is taller than 1 block, so the hill must not be steeper than 45 degrees.
fn hill_height(x: f64, z: f64) -> f64 {
    const HEIGHT: f64 = 5.0;
    const RADIUS: f64 = 9.0;
    let distance = (x - 10.0).hypot(z - 17.0).min(RADIUS);
    f64::midpoint(1.0, (PI * distance / RADIUS).cos()) * HEIGHT
}

#[cfg(test)]
mod tests {
    use battleground_tree::material::Material::{Air, Dirt, SmoothStone};

    use super::{GROUND, LEVELS, POST, hill_height, material_at};
    use battleground_tree::tree::block_size;

    fn centers_of_smallest_blocks() -> impl Iterator<Item = f64> {
        let size = block_size(LEVELS.smallest);
        core::iter::successors(Some(size / 2.0), move |center| Some(center + size))
            .take_while(|&center| center < block_size(LEVELS.top))
    }

    fn blocks_of_dirt(x: f64, z: f64) -> usize {
        centers_of_smallest_blocks()
            .filter(|&y| y < GROUND + hill_height(x, z))
            .count()
    }

    #[test]
    fn the_hill_is_settled() {
        let size = block_size(LEVELS.smallest);
        for x in centers_of_smallest_blocks() {
            for z in centers_of_smallest_blocks() {
                let here = blocks_of_dirt(x, z);
                for (next_x, next_z) in [(x + size, z), (x, z + size)] {
                    let next = blocks_of_dirt(next_x, next_z);
                    assert!(
                        here.abs_diff(next) <= 1,
                        "a drop from {here} to {next} blocks at ({x}, {z})"
                    );
                }
            }
        }
    }

    #[test]
    fn the_wall_has_a_doorway_and_the_post_is_one_block_wide() {
        assert_eq!(material_at([7.0, 10.5, 10.25]), SmoothStone, "the wall");
        assert_eq!(material_at([13.5, 9.5, 10.25]), Air, "the doorway");
        assert_eq!(material_at([21.125, 11.0, 13.125]), SmoothStone, "the post");
        assert_eq!(material_at([10.0, 12.5, 17.0]), Dirt, "the hill");
        assert_eq!(material_at([16.0, 9.5, 10.25]), SmoothStone, "after it");
        let width = POST.x.end - POST.x.start;
        assert!(
            (width - block_size(LEVELS.smallest)).abs() < f64::EPSILON,
            "the post is {width} m wide"
        );
    }
}
