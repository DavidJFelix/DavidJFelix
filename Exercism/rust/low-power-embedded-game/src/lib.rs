// None if the division is undefined: a zero `divisor`, or `i16::MIN / -1`, which overflows.
#[must_use]
pub const fn divmod(dividend: i16, divisor: i16) -> Option<(i16, i16)> {
    match (dividend.checked_div(divisor), dividend.checked_rem(divisor)) {
        (Some(quotient), Some(remainder)) => Some((quotient, remainder)),
        _ => None,
    }
}

pub fn evens<T>(iter: impl Iterator<Item = T>) -> impl Iterator<Item = T> {
    iter.step_by(2)
}

#[derive(Debug)]
pub struct Position(pub i16, pub i16);

impl Position {
    // None if the distance from the origin does not fit in an `i16`.
    #[must_use]
    pub const fn manhattan(&self) -> Option<i16> {
        let &Self(x, y) = self;
        match (x.checked_abs(), y.checked_abs()) {
            (Some(x_distance), Some(y_distance)) => x_distance.checked_add(y_distance),
            _ => None,
        }
    }
}
