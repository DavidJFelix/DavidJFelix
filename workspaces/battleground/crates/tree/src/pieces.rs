// The flat pieces of surface that one block draws.

use crate::cube::{CENTER, Cube, Offset, Step, join, without};
use crate::material::Material;
use crate::shape::{Drawn, Surroundings, bigger_value, block_values, face_triangles, is_zero};
use crate::tree::block_size;
use crate::vector::{Vector, dot, doubled_area, minus};

// The surface stops at one of these steps between two points of a block. The values there are whole
// or half numbers, so nearly all stops are exact.
const STEPS: f64 = 840.0;

// Positions count in these units, so that they are exact and two blocks agree on them.
pub const UNITS_PER_METER: f64 = STEPS * 2.0;

// From the open side of the piece, the points turn counterclockwise.
#[derive(Clone, Debug)]
pub struct Piece {
    pub material: Material,
    pub points: Vec<Vector>,
}

#[derive(Clone, Copy, Debug)]
struct Point {
    place: Vector,
    value: f64,
}

pub fn block_pieces(surroundings: &Surroundings<'_>, level: i8, low: Vector) -> Vec<Piece> {
    let own = surroundings.around.at(CENTER).node.summary();
    let half = STEPS * block_size(level);
    let place = |point: Offset| {
        let [x, y, z] = point.map(Step::sign);
        let [low_x, low_y, low_z] = low.map(|start| UNITS_PER_METER.mul_add(start, half));
        [
            half.mul_add(x, low_x),
            half.mul_add(y, low_y),
            half.mul_add(z, low_z),
        ]
    };
    if own == Material::SmoothStone {
        return face_triangles()
            .filter_map(|triangle| {
                let [face, _, _] = triangle;
                let other = surroundings.around.at(face);
                if other.drawn != Drawn::Bigger || other.node.summary() == Material::SmoothStone {
                    return None;
                }
                let points = triangle.map(|point| Point {
                    place: place(point),
                    value: bigger_value(surroundings, point),
                });
                bare_stone(
                    points,
                    other.node.summary(),
                    beyond(place(face), place(CENTER)),
                )
            })
            .collect();
    }
    let values = block_values(surroundings);
    let at = |point: Offset| Point {
        place: place(point),
        value: values.at(point),
    };
    face_triangles()
        .flat_map(|triangle| {
            let [face, _, _] = triangle;
            let other = surroundings.around.at(face);
            let on_face = (other.drawn != Drawn::Smaller)
                .then(|| {
                    face_piece(FacePieceParams {
                        points: triangle.map(at),
                        own,
                        other: other.node.summary(),
                        is_other_bigger: other.drawn == Drawn::Bigger,
                        center: place(CENTER),
                    })
                })
                .flatten();
            [on_face, slope_piece(&values, triangle, at)]
        })
        .flatten()
        .collect()
}

struct FacePieceParams {
    points: [Point; 3],
    own: Material,
    other: Material,
    is_other_bigger: bool,
    center: Vector,
}

fn face_piece(
    FacePieceParams {
        points,
        own,
        other,
        is_other_bigger,
        center,
    }: FacePieceParams,
) -> Option<Piece> {
    let [face, _, _] = points;
    if other == Material::SmoothStone {
        return bare_stone(points, own, center);
    }
    let is_flat = points.iter().all(|point| is_zero(point.value));
    let toward = match (own, other) {
        (Material::Dirt, Material::Air) => beyond(face.place, center),
        // The small block draws for both sides of a border.
        (Material::Air, Material::Dirt) if is_other_bigger => center,
        _ => return None,
    };
    if is_flat {
        piece(
            Material::Dirt,
            points.map(|point| point.place).to_vec(),
            toward,
        )
    } else {
        None
    }
}

fn bare_stone(points: [Point; 3], cover: Material, toward: Vector) -> Option<Piece> {
    let is_flat = points.iter().all(|point| is_zero(point.value));
    if is_flat && cover == Material::Dirt {
        return None;
    }
    let [first, second, third] = points;
    let bare = [(first, second), (second, third), (third, first)]
        .into_iter()
        .flat_map(|(from, to)| {
            let start = (from.value <= 0.0).then_some(from.place);
            [start, crossing(from, to)]
        })
        .flatten()
        .collect();
    piece(Material::SmoothStone, bare, toward)
}

// The block's center and a triangle on its face make a tetrahedron, and the surface cuts it.
fn slope_piece(
    values: &Cube<f64>,
    triangle: [Offset; 3],
    at: impl Fn(Offset) -> Point,
) -> Option<Piece> {
    let [face, edge, corner] = triangle;
    let points = [CENTER, face, edge, corner].map(&at);
    if points.iter().all(|point| point.value <= 0.0) {
        return None;
    }
    if points.iter().all(|point| point.value >= 0.0) {
        return flat_side(values, triangle, at);
    }
    let inside: Vec<Point> = points
        .into_iter()
        .filter(|point| point.value > 0.0)
        .collect();
    let outside: Vec<Point> = points
        .into_iter()
        .filter(|point| point.value < 0.0)
        .collect();
    let on_surface = points
        .into_iter()
        .filter(|point| is_zero(point.value))
        .map(|point| point.place);
    let open = outside.first()?.place;
    let cuts = inside.iter().enumerate().flat_map(|(index, &from)| {
        let mut row: Vec<Vector> = outside
            .iter()
            .filter_map(|&to| crossing(from, to))
            .collect();
        // Two rows of two cuts: turn the second row back, so the 4 points go around.
        if index > 0 {
            row.reverse();
        }
        row
    });
    piece(Material::Dirt, on_surface.chain(cuts).collect(), open)
}

// Two tetrahedra share such a side, and only the one with the dirt draws it.
fn flat_side(
    values: &Cube<f64>,
    [face, edge, corner]: [Offset; 3],
    at: impl Fn(Offset) -> Point,
) -> Option<Piece> {
    // Each side, and the point of the tetrahedron across it.
    let sides = [
        ([CENTER, edge, corner], face, without(edge, face)),
        (
            [CENTER, face, corner],
            edge,
            without(corner, without(edge, face)),
        ),
        (
            [CENTER, face, edge],
            corner,
            join(edge, corner.map(Step::opposite)),
        ),
    ];
    sides
        .into_iter()
        .find(|&(side, inner, across)| {
            side.iter().all(|&point| is_zero(values.at(point)))
                && values.at(inner) > 0.0
                && values.at(across) <= 0.0
        })
        .and_then(|(side, _, across)| {
            piece(
                Material::Dirt,
                side.map(|point| at(point).place).to_vec(),
                at(across).place,
            )
        })
}

fn crossing(from: Point, to: Point) -> Option<Vector> {
    let (inside, outside) = if from.value > to.value {
        (from, to)
    } else {
        (to, from)
    };
    if inside.value <= 0.0 || outside.value >= 0.0 {
        return None;
    }
    // Always from the dirt end, so each block that has this line gets the same point.
    let steps = (STEPS * inside.value / (inside.value - outside.value)).floor();
    let [x, y, z] = inside.place;
    let [along_x, along_y, along_z] =
        minus(outside.place, inside.place).map(|length| length / STEPS);
    Some([
        steps.mul_add(along_x, x),
        steps.mul_add(along_y, y),
        steps.mul_add(along_z, z),
    ])
}

fn beyond(middle: Vector, from: Vector) -> Vector {
    let [x, y, z] = middle;
    let [step_x, step_y, step_z] = minus(middle, from);
    [x + step_x, y + step_y, z + step_z]
}

fn piece(material: Material, mut points: Vec<Vector>, toward: Vector) -> Option<Piece> {
    let normal = doubled_area(&points);
    if dot(normal, normal) <= 0.0 {
        return None;
    }
    let first = points.first().copied()?;
    if dot(normal, minus(toward, first)) < 0.0 {
        points.reverse();
    }
    Some(Piece { material, points })
}
