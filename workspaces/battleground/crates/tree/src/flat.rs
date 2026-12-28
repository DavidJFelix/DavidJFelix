// Joins the pieces that lie flat against each other, and splits the result into few triangles.

use std::collections::{BTreeMap, BTreeSet};

use spade::handles::FixedVertexHandle;
use spade::{ConstrainedDelaunayTriangulation, HasPosition, InsertionError, Point2, Triangulation};

use crate::material::Material;
use crate::pieces::Piece;
use crate::vector::{Vector, cross, dot, doubled_area, key, minus, plus, shortest_whole, times};

/// A flat triangle of surface. From its open side, the corners turn counterclockwise.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Triangle {
    pub material: Material,
    pub corners: [Vector; 3],
}

pub type Key = [u64; 3];

// One end of a side of a flat part. `change` is 1 where an outline starts to follow the side, and -1
// where it stops.
#[derive(Clone, Copy, Debug)]
pub struct End {
    material: Material,
    normal: Vector,
    direction: Vector,
    place: Vector,
    change: f64,
}

impl End {
    pub const fn place(&self) -> Vector {
        self.place
    }

    pub fn scaled_and_moved(self, scale: f64, by: Vector) -> Self {
        Self {
            place: plus(times(self.place, [scale; 3]), by),
            ..self
        }
    }
}

// The parts of two sections do not join, so each section can be drawn without the other.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct PlaneKey {
    section: Key,
    material: Material,
    normal: Key,
    height: u64,
}

#[derive(Clone, Copy, Debug)]
struct Turn {
    line: [Key; 2],
    plane: PlaneKey,
    along: f64,
    end: End,
}

impl Turn {
    fn new(section: Key, end: End) -> Self {
        let End {
            material,
            normal,
            direction,
            place,
            ..
        } = end;
        Self {
            line: [key(direction), key(cross(place, direction))],
            plane: PlaneKey {
                section,
                material,
                normal: key(normal),
                height: (dot(normal, place) + 0.0).to_bits(),
            },
            along: dot(place, direction),
            end,
        }
    }
}

fn sorted(mut turns: Vec<Turn>) -> Vec<Turn> {
    turns.sort_unstable_by(|left, right| {
        (left.line, left.plane)
            .cmp(&(right.line, right.plane))
            .then(left.along.total_cmp(&right.along))
    });
    turns
}

// The ends that are left when the pieces of one block join.
pub fn outline_ends(pieces: &[Piece]) -> Vec<End> {
    let turns = sorted(
        pieces
            .iter()
            .flat_map(piece_ends)
            .map(|end| Turn::new([0; 3], end))
            .collect(),
    );
    turns
        .chunk_by(is_same_outline)
        .flat_map(|outline| {
            let mut depth = 0.0;
            outline
                .chunk_by(is_same_place)
                .filter_map(|here| {
                    let before = depth;
                    let change: f64 = here.iter().map(|turn| turn.end.change).sum();
                    depth += change;
                    let is_on_outline = before.abs() > 0.0 || depth.abs() > 0.0;
                    let end = here.first().map(|turn| turn.end)?;
                    is_on_outline.then_some(End { change, ..end })
                })
                .collect::<Vec<_>>()
        })
        .collect()
}

// Two flat parts that touch share all the corners on the line between them, so there are no gaps.
pub fn join_flat(ends: Vec<(Key, End)>, own_section: Key) -> Result<Vec<Triangle>, InsertionError> {
    let turns = sorted(
        ends.into_iter()
            .map(|(section, end)| Turn::new(section, end))
            .collect(),
    );
    let corners: BTreeSet<Key> = turns
        .chunk_by(is_same_outline)
        .flat_map(net_turns)
        .map(|turn| key(turn.end.place))
        .collect();
    let mut outlines: BTreeMap<PlaneKey, Vec<[Vector; 2]>> = BTreeMap::new();
    for on_line in turns.chunk_by(|left, right| left.line == right.line) {
        let mut stops: Vec<Turn> = on_line
            .iter()
            .filter(|turn| corners.contains(&key(turn.end.place)))
            .copied()
            .collect();
        stops.sort_unstable_by(|left, right| left.along.total_cmp(&right.along));
        stops.dedup_by_key(|stop| key(stop.end.place));
        for in_plane in on_line.chunk_by(is_same_outline) {
            if let Some(first) = in_plane
                .first()
                .filter(|turn| turn.plane.section == own_section)
            {
                outlines
                    .entry(first.plane)
                    .or_default()
                    .extend(sides_between(&stops, &net_turns(in_plane)));
            }
        }
    }
    let parts = outlines
        .into_iter()
        .map(|(plane, sides)| split_into_triangles(plane, &sides))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(parts.into_iter().flatten().collect())
}

fn is_same_outline(left: &Turn, right: &Turn) -> bool {
    left.line == right.line && left.plane == right.plane
}

fn is_same_place(left: &Turn, right: &Turn) -> bool {
    key(left.end.place) == key(right.end.place)
}

fn piece_ends(piece: &Piece) -> impl Iterator<Item = End> {
    let normal = shortest_whole(doubled_area(&piece.points));
    let next = piece.points.iter().cycle().skip(1);
    piece.points.iter().zip(next).flat_map(move |(&from, &to)| {
        let direction = forward(shortest_whole(minus(to, from)));
        let end = |place, change| End {
            material: piece.material,
            normal,
            direction,
            place,
            change,
        };
        [end(from, 1.0), end(to, -1.0)]
    })
}

// A direction and its opposite give the same result, so both sides of a line get one key.
fn forward(direction: Vector) -> Vector {
    let is_backward = direction
        .iter()
        .find(|length| length.abs() > 0.0)
        .is_some_and(|&length| length < 0.0);
    if is_backward {
        direction.map(|length| -length)
    } else {
        direction
    }
}

// Pieces that touch cancel the side between them.
fn net_turns(turns: &[Turn]) -> Vec<Turn> {
    turns
        .chunk_by(is_same_place)
        .filter_map(|here| {
            let change: f64 = here.iter().map(|turn| turn.end.change).sum();
            let first = here.first().copied()?;
            (change.abs() > 0.0).then_some(Turn {
                end: End {
                    change,
                    ..first.end
                },
                ..first
            })
        })
        .collect()
}

fn sides_between(stops: &[Turn], turns: &[Turn]) -> Vec<[Vector; 2]> {
    let mut depth = 0.0;
    // cSpell:words peekable
    let mut changes = turns.iter().peekable();
    let mut sides = Vec::new();
    for (from, to) in stops.iter().zip(stops.iter().skip(1)) {
        while let Some(turn) = changes.next_if(|turn| turn.along <= from.along) {
            depth += turn.end.change;
        }
        if depth > 0.0 {
            sides.push([from.end.place, to.end.place]);
        } else if depth < 0.0 {
            sides.push([to.end.place, from.end.place]);
        }
    }
    sides
}

struct Corner {
    flat: Point2<f64>,
    place: Vector,
}

impl HasPosition for Corner {
    type Scalar = f64;

    fn position(&self) -> Point2<f64> {
        self.flat
    }
}

fn split_into_triangles(
    plane: PlaneKey,
    sides: &[[Vector; 2]],
) -> Result<Vec<Triangle>, InsertionError> {
    let normal = plane.normal.map(f64::from_bits);
    let corner = |place| Corner {
        flat: seen_from(normal, place),
        place,
    };
    let mut triangulation = ConstrainedDelaunayTriangulation::<Corner>::new();
    let mut ends: Vec<[FixedVertexHandle; 2]> = Vec::with_capacity(sides.len());
    for &[from, to] in sides {
        let start = triangulation.insert(corner(from))?;
        let end = triangulation.insert(corner(to))?;
        triangulation.add_constraint(start, end);
        ends.push([start, end]);
    }
    // The surface is on the left of each side, and it goes on until the next side.
    let mut to_visit: Vec<_> = ends
        .iter()
        .filter_map(|&[start, end]| triangulation.get_edge_from_neighbors(start, end))
        .filter_map(|side| side.face().as_inner())
        .collect();
    let mut inside = BTreeMap::new();
    while let Some(face) = to_visit.pop() {
        let corners = face.vertices().map(|vertex| vertex.data().place);
        if inside.insert(face.index(), corners).is_none() {
            to_visit.extend(
                face.adjacent_edges()
                    .iter()
                    .filter(|side| !side.is_constraint_edge())
                    .filter_map(|side| side.rev().face().as_inner()),
            );
        }
    }
    Ok(inside
        .into_values()
        .map(|corners| Triangle {
            material: plane.material,
            corners,
        })
        .collect())
}

fn seen_from([normal_x, normal_y, normal_z]: Vector, [x, y, z]: Vector) -> Point2<f64> {
    let [size_x, size_y, size_z] = [normal_x.abs(), normal_y.abs(), normal_z.abs()];
    let (across, up, toward) = if size_x >= size_y && size_x >= size_z {
        (y, z, normal_x)
    } else if size_y >= size_z {
        (z, x, normal_y)
    } else {
        (x, y, normal_z)
    };
    if toward > 0.0 {
        Point2::new(across, up)
    } else {
        Point2::new(up, across)
    }
}
