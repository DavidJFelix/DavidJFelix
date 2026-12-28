// Vector math on `f64` numbers. Every position is a whole number times a power of 2, so it is exact.
//
// `mul_add` is not here, because a browser has no instruction for it and runs it about 20 times slower.

// A place or a direction, as x, y, and z.
pub type Vector = [f64; 3];

pub fn minus([to_x, to_y, to_z]: Vector, [from_x, from_y, from_z]: Vector) -> Vector {
    [to_x - from_x, to_y - from_y, to_z - from_z]
}

pub fn plus([x, y, z]: Vector, [more_x, more_y, more_z]: Vector) -> Vector {
    [x + more_x, y + more_y, z + more_z]
}

pub fn times([x, y, z]: Vector, [by_x, by_y, by_z]: Vector) -> Vector {
    [x * by_x, y * by_y, z * by_z]
}

pub fn dot(left: Vector, right: Vector) -> f64 {
    let [x, y, z] = times(left, right);
    x + y + z
}

pub fn cross([left_x, left_y, left_z]: Vector, [right_x, right_y, right_z]: Vector) -> Vector {
    minus(
        times([left_y, left_z, left_x], [right_z, right_x, right_y]),
        times([left_z, left_x, left_y], [right_y, right_z, right_x]),
    )
}

// The vector points to the side from which the points turn counterclockwise.
pub fn doubled_area(points: &[Vector]) -> Vector {
    let Some((&first, rest)) = points.split_first() else {
        return [0.0; 3];
    };
    rest.iter()
        .zip(rest.iter().skip(1))
        .map(|(&second, &third)| cross(minus(second, first), minus(third, first)))
        .fold([0.0; 3], plus)
}

pub fn shortest_whole(vector: Vector) -> Vector {
    let divisor = vector.into_iter().map(f64::abs).fold(0.0, common_divisor);
    if divisor > 0.0 {
        vector.map(|length| length / divisor)
    } else {
        vector
    }
}

fn common_divisor(larger: f64, smaller: f64) -> f64 {
    if smaller > 0.0 {
        common_divisor(smaller, larger % smaller)
    } else {
        larger
    }
}

// `f64` is not `Ord`, so sorted maps use the bits.
pub fn key(vector: Vector) -> [u64; 3] {
    // Adding 0 turns -0 into 0, which has other bits.
    vector.map(|length| (length + 0.0).to_bits())
}
