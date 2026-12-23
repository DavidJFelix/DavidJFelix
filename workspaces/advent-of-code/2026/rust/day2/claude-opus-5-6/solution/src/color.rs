use std::error::Error;
use std::fmt::{Display, Formatter, Result as FmtResult};

const PATTERN_LENGTH: u64 = 6;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Color {
    Red,
    Orange,
    Yellow,
    Green,
    Blue,
    Violet,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct UnknownColor(char);

impl Display for UnknownColor {
    fn fmt(&self, f: &mut Formatter<'_>) -> FmtResult {
        write!(f, "unknown waypoint color {:?}", self.0)
    }
}

impl Error for UnknownColor {}

impl TryFrom<char> for Color {
    type Error = UnknownColor;

    fn try_from(letter: char) -> Result<Self, Self::Error> {
        match letter {
            'r' => Ok(Self::Red),
            'o' => Ok(Self::Orange),
            'y' => Ok(Self::Yellow),
            'g' => Ok(Self::Green),
            'b' => Ok(Self::Blue),
            'v' => Ok(Self::Violet),
            _ => Err(UnknownColor(letter)),
        }
    }
}

impl Color {
    const fn pattern_offset(self) -> u64 {
        match self {
            Self::Red => 0,
            Self::Orange => 1,
            Self::Yellow => 2,
            Self::Green => 3,
            Self::Blue => 4,
            Self::Violet => 5,
        }
    }

    pub const fn distance_to_next(self, target: Self) -> u64 {
        let from = self.pattern_offset();
        let to = target.pattern_offset();
        let gap = from.abs_diff(to);

        if from < to {
            gap
        } else {
            PATTERN_LENGTH.saturating_sub(gap)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Color, UnknownColor};
    use test_case::test_case;

    #[test_case(Color::Red, Color::Orange, 1; "the waypoint directly in front")]
    #[test_case(Color::Orange, Color::Blue, 3; "ahead in the same pattern")]
    #[test_case(Color::Red, Color::Violet, 5; "the far end of the same pattern")]
    #[test_case(Color::Red, Color::Red, 6; "the first color again")]
    #[test_case(Color::Violet, Color::Violet, 6; "the last color again")]
    #[test_case(Color::Violet, Color::Red, 1; "the start of the next pattern")]
    #[test_case(Color::Violet, Color::Blue, 5; "behind in the pattern")]
    fn measures_the_distance_to_the_next_waypoint(from: Color, to: Color, expected: u64) {
        assert_eq!(from.distance_to_next(to), expected, "{from:?} to {to:?}");
    }

    #[test_case('i'; "indigo")]
    #[test_case('R'; "uppercase")]
    #[test_case(' '; "space")]
    fn rejects_an_unknown_color(letter: char) {
        assert_eq!(
            Color::try_from(letter),
            Err(UnknownColor(letter)),
            "{letter:?} is not a waypoint color"
        );
    }
}
