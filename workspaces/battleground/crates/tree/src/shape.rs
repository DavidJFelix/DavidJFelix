// How much dirt there is at the points of a block: the rules that make dirt slope.
//
// A block has 27 points: its center, the centers of its 6 faces, the middles of its 12 edges, and
// its 8 corners. A value above 0 is inside dirt, a value below 0 is in air, and the drawn surface
// is where the value is 0. Smooth stone does not use these values, because it stays square.

use crate::cube::{
    AXES, CENTER, CORNERS, Cube, FACES, Offset, Step, blocks_at, edge_sides, join, keep, without,
};
use crate::material::Material;

// Compared with the block that looks at the place.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Drawn {
    Smaller,
    Same,
    Bigger,
}

// When `drawn` is `Bigger`, `material` is that of the whole bigger block.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Seen {
    pub material: Material,
    pub drawn: Drawn,
}

impl Seen {
    fn is_bigger_slope(self) -> bool {
        self.drawn == Drawn::Bigger && self.material != Material::SmoothStone
    }
}

// Blocks with the same surroundings have the same shape.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Surroundings {
    pub around: Cube<Seen>,
    pub around_parent: Cube<Material>,
    pub side_in_parent: [bool; 3],
}

pub fn block_values(surroundings: &Surroundings) -> Cube<f64> {
    let materials = surroundings.around.map(|seen| seen.material);
    if surroundings.around.all(|seen| !seen.is_bigger_slope()) {
        return Cube::from_fn(|point| {
            if is_lone_corner(&materials, point) {
                LONE_CORNER
            } else {
                plain_value(&materials, point)
            }
        });
    }
    let bent = Cube::from_fn(|point| border_value(surroundings, &materials, point));
    // The block across such a face cannot see this center, so the center must match the material.
    let has_flat_face = face_triangles().any(|[face, edge, corner]| {
        [face, edge, corner]
            .iter()
            .all(|&point| is_zero(bent.at(point)))
    });
    Cube::from_fn(|point| {
        if point == CENTER && has_flat_face {
            plain_value(&materials, point)
        } else {
            bent.at(point)
        }
    })
}

// Values count in half blocks, so a value of the bigger block counts double here. Double the average
// of the two nearest points of the parent is their sum.
pub fn bigger_value(surroundings: &Surroundings, point: Offset) -> f64 {
    let [x, y, z] = point;
    let [side_x, side_y, side_z] = surroundings.side_in_parent;
    let ends = [
        parent_steps(side_x, x),
        parent_steps(side_y, y),
        parent_steps(side_z, z),
    ];
    let inner = ends.map(|(inner, _)| inner);
    let outer = ends.map(|(_, outer)| outer);
    bigger_point_value(&surroundings.around_parent, inner)
        + bigger_point_value(&surroundings.around_parent, outer)
}

// Each triangle is a face center, an edge middle, and a corner.
pub fn face_triangles() -> impl Iterator<Item = [Offset; 3]> {
    CORNERS.iter().flat_map(|&corner| {
        AXES.iter().flat_map(move |&axis| {
            let face = keep(corner, axis);
            edge_sides(without(corner, face)).map(|side| [face, join(face, side), corner])
        })
    })
}

pub fn is_zero(value: f64) -> bool {
    value.abs() < f64::EPSILON
}

// With this value, a dirt block with air on 3 sides has a flat cut corner.
const LONE_CORNER: f64 = -2.0;

fn is_lone_corner(materials: &Cube<Material>, point: Offset) -> bool {
    point.iter().all(|step| !step.is_middle())
        && materials.at(CENTER) == Material::Dirt
        && AXES
            .iter()
            .all(|&axis| materials.at(keep(point, axis)) == Material::Air)
}

fn plain_value(materials: &Cube<Material>, point: Offset) -> f64 {
    let own = materials.at(CENTER);
    match point.iter().filter(|step| step.is_middle()).count() {
        3 if own == Material::Dirt => 1.0,
        3 => -1.0,
        2 => face_value(own, materials.at(point)),
        1 => edge_value(materials, CENTER, point),
        _ => corner_value(materials, point),
    }
}

fn face_value(own: Material, other: Material) -> f64 {
    match (own == Material::Dirt, other == Material::Air) {
        (true, false) => 1.0,
        (false, true) => -1.0,
        (true, true) | (false, false) => 0.0,
    }
}

fn edge_value(materials: &Cube<Material>, base: Offset, edge: Offset) -> f64 {
    let is_air = |material| material == Material::Air;
    let [side, other_side] = edge_sides(edge);
    let [first, second, third, fourth] =
        [CENTER, side, edge, other_side].map(|offset| materials.at(join(base, offset)));
    let air_count = [first, second, third, fourth]
        .into_iter()
        .filter(|&material| is_air(material))
        .count();
    match air_count {
        0 => 1.0,
        1 => {
            let beside_the_air = if is_air(first) || is_air(third) {
                [second, fourth]
            } else {
                [first, third]
            };
            if beside_the_air.contains(&Material::Dirt) {
                1.0
            } else {
                0.0
            }
        }
        2 if is_air(first) != is_air(third) => 0.0,
        _ => -1.0,
    }
}

// These numbers come from trials, and they give few flat pieces.
fn corner_value(materials: &Cube<Material>, corner: Offset) -> f64 {
    let edges = AXES.map(|axis| {
        let along = keep(corner, axis);
        let edge = without(corner, along);
        [CENTER, along].map(|base| edge_value(materials, base, edge))
    });
    let above = edges
        .as_flattened()
        .iter()
        .filter(|&&value| value > 0.0)
        .count();
    let below = edges
        .as_flattened()
        .iter()
        .filter(|&&value| value < 0.0)
        .count();
    let air_count = blocks_at(corner)
        .filter(|&block| materials.at(block) == Material::Air)
        .count();
    match (above, below, air_count) {
        (0, 2 | 4 | 6, _) => -1.0,
        (6, 0, 1..) | (5, 0, 2) => 2.0,
        (4..=6, 0, _) => 1.0,
        _ => 0.0,
    }
}

// Both sides must have the same values where they touch, or the surface has a hole. In trials, the
// lowest average gave the smoothest slope.
fn border_value(surroundings: &Surroundings, materials: &Cube<Material>, point: Offset) -> f64 {
    if is_on_bigger(surroundings, point) {
        return bigger_value(surroundings, point);
    }
    FACES
        .iter()
        .filter(|&&face| without(face, point) == face)
        .map(|&face| (join(point, face), join(point, face.map(Step::opposite))))
        .filter(|&(near, _)| is_on_bigger(surroundings, near))
        .map(|(near, far)| {
            f64::midpoint(
                bigger_value(surroundings, near),
                plain_value(materials, far),
            )
        })
        .reduce(f64::min)
        .unwrap_or_else(|| plain_value(materials, point))
}

fn is_on_bigger(surroundings: &Surroundings, point: Offset) -> bool {
    blocks_at(point).any(|block| surroundings.around.at(block).is_bigger_slope())
}

const fn parent_steps(is_high: bool, step: Step) -> (Step, Step) {
    match (is_high, step) {
        (false, Step::Low) => (Step::Low, Step::Low),
        (false, Step::Middle) => (Step::Middle, Step::Low),
        (false, Step::High) | (true, Step::Low) => (Step::Middle, Step::Middle),
        (true, Step::Middle) => (Step::Middle, Step::High),
        (true, Step::High) => (Step::High, Step::High),
    }
}

fn bigger_point_value(around_parent: &Cube<Material>, point: Offset) -> f64 {
    let is_face_center = FACES.contains(&point);
    if is_face_center {
        face_value(around_parent.at(point), around_parent.at(CENTER))
    } else {
        plain_value(around_parent, point)
    }
}
