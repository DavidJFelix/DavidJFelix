use crate::color::{Color, UnknownColor};
use std::cmp::Reverse;
use std::iter::once;
use std::str::FromStr;

const START: Color = Color::Red;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Program(Vec<Color>);

impl FromStr for Program {
    type Err = UnknownColor;

    fn from_str(input: &str) -> Result<Self, Self::Err> {
        input
            .trim()
            .chars()
            .map(Color::try_from)
            .collect::<Result<_, _>>()
            .map(Self)
    }
}

impl Program {
    pub fn total_distance(&self) -> u64 {
        let targets = self.0.iter().copied();

        once(START)
            .chain(targets.clone())
            .zip(targets)
            .map(|(from, to)| from.distance_to_next(to))
            .sum()
    }

    // From each color, the furthest target is that same color, and the next
    // furthest is the color behind it.
    pub fn rearrange_furthest_first(&self) -> Self {
        let mut colors = self.0.clone();
        colors.sort_by_key(|color| Reverse(START.distance_to_next(*color)));

        Self(colors)
    }
}

#[cfg(test)]
mod tests {
    use super::Program;
    use crate::color::Color;
    use test_case::test_case;

    // These programs are puzzle data, not words.
    // cSpell:disable
    #[test_case("obbvb", 16; "worked example")]
    #[test_case("roygbv", 11; "pattern order")]
    #[test_case("vbgyor", 30; "reverse pattern order")]
    #[test_case("vvvvvv", 35; "one color")]
    #[test_case("obbvb\n", 16; "trailing newline")]
    // cSpell:enable
    #[test_case("", 0; "no instructions")]
    fn adds_up_the_distance_of_each_instruction(input: &str, expected: u64) {
        assert_eq!(
            input
                .parse()
                .map(|program: Program| program.total_distance()),
            Ok(expected),
            "program {input:?}"
        );
    }

    // cSpell:disable
    #[test_case("rybryb", "rrbbyy"; "worked example")]
    #[test_case("vrvbvg", "rvvvbg"; "one color most of the time")]
    #[test_case("roygbv", "rvbgyo"; "each color once")]
    #[test_case("oyo", "yoo"; "no instruction for the starting color")]
    // cSpell:enable
    #[test_case("", ""; "no instructions")]
    fn rearranges_the_instructions_furthest_first(input: &str, expected: &str) {
        assert_eq!(
            input
                .parse()
                .map(|program: Program| program.rearrange_furthest_first()),
            expected.parse(),
            "program {input:?}"
        );
    }

    // cSpell:disable
    #[test_case("rybryb", 32; "worked example")]
    #[test_case("vrvbvg", 33; "one color most of the time")]
    #[test_case("groovyyoyo", 55; "no blue instructions")]
    #[test_case("roygbvroygbvroygbv", 103; "each color three times")]
    // cSpell:enable
    fn adds_up_the_distance_of_a_rearranged_program(input: &str, expected: u64) {
        assert_eq!(
            input
                .parse()
                .map(|program: Program| program.rearrange_furthest_first().total_distance()),
            Ok(expected),
            "program {input:?}"
        );
    }

    #[test]
    fn reports_the_first_unknown_color() {
        assert_eq!(
            "rox".parse::<Program>().err(),
            Color::try_from('x').err(),
            "the program has an unknown color"
        );
    }
}
