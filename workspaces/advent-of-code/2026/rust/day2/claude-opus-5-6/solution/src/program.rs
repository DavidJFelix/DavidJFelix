use crate::color::{Color, UnknownColor};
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

    #[test]
    fn reports_the_first_unknown_color() {
        assert_eq!(
            "rox".parse::<Program>().err(),
            Color::try_from('x').err(),
            "the program has an unknown color"
        );
    }
}
