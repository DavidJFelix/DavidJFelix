use std::cmp::Reverse;
use std::error::Error;
use std::fmt::{Display, Formatter, Result as FmtResult};
use std::iter::{once, successors};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Color {
    Red,
    Orange,
    Yellow,
    Green,
    Blue,
    Violet,
}

impl Color {
    const fn from_letter(letter: char) -> Option<Self> {
        match letter {
            'r' => Some(Self::Red),
            'o' => Some(Self::Orange),
            'y' => Some(Self::Yellow),
            'g' => Some(Self::Green),
            'b' => Some(Self::Blue),
            'v' => Some(Self::Violet),
            _ => None,
        }
    }

    const fn successor(self) -> Self {
        match self {
            Self::Red => Self::Orange,
            Self::Orange => Self::Yellow,
            Self::Yellow => Self::Green,
            Self::Green => Self::Blue,
            Self::Blue => Self::Violet,
            Self::Violet => Self::Red,
        }
    }

    fn distance_to_next(self, target: Self) -> usize {
        successors(Some(self.successor()), |&color| {
            (color != target).then(|| color.successor())
        })
        .count()
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct UnknownColor {
    position: usize,
    letter: char,
}

impl Display for UnknownColor {
    fn fmt(&self, f: &mut Formatter<'_>) -> FmtResult {
        write!(
            f,
            "character {} is {:?}, and the waypoint colors are r, o, y, g, b, and v",
            self.position, self.letter
        )
    }
}

impl Error for UnknownColor {}

const START: Color = Color::Red;

pub fn parse(input: &str) -> Result<Vec<Color>, UnknownColor> {
    (1..)
        .zip(input.trim_end().chars())
        .map(|(position, letter)| {
            Color::from_letter(letter).ok_or(UnknownColor { position, letter })
        })
        .collect()
}

pub fn total_distance(program: &[Color]) -> usize {
    once(&START)
        .chain(program)
        .zip(program)
        .map(|(&from, &target)| from.distance_to_next(target))
        .sum()
}

pub fn rearrange_furthest_first(program: &[Color]) -> Vec<Color> {
    let mut rearranged = program.to_vec();
    // One sort by distance from the start gives the furthest instruction at each step. After the
    // robot moves to the furthest instruction, the unused instructions keep their order of distance
    // from the robot.
    rearranged.sort_unstable_by_key(|&color| Reverse(START.distance_to_next(color)));
    rearranged
}

#[cfg(test)]
mod tests {
    use std::iter::once;

    use test_case::test_case;

    use super::{Color, START, UnknownColor, parse, rearrange_furthest_first, total_distance};

    // cSpell:disable
    #[test_case("obbvb", 16; "the example that the puzzle walks through")]
    #[test_case("roygbv", 11; "each color in the order of the pattern")]
    #[test_case("vbgyor", 30; "each color against the order of the pattern")]
    #[test_case("vvvvvv", 35; "violet six times")]
    // cSpell:enable
    fn example_program_travels_the_distance_that_the_puzzle_gives(letters: &str, distance: usize) {
        assert_eq!(
            parse(letters).map(|program| total_distance(&program)),
            Ok(distance),
            "the puzzle gives a total distance of {distance} for the program {letters}"
        );
    }

    #[test_case(Color::Red, Color::Orange, 1; "red to orange, the waypoint directly in front")]
    #[test_case(Color::Red, Color::Red, 6; "red to the next red")]
    #[test_case(Color::Orange, Color::Blue, 3; "orange to blue")]
    #[test_case(Color::Blue, Color::Blue, 6; "blue to the next blue")]
    #[test_case(Color::Blue, Color::Violet, 1; "blue to violet")]
    #[test_case(Color::Violet, Color::Blue, 5; "violet to blue, past the end of the pattern")]
    fn one_instruction_travels_the_distance_that_the_puzzle_gives(
        from: Color,
        target: Color,
        distance: usize,
    ) {
        assert_eq!(
            from.distance_to_next(target),
            distance,
            "the next {target:?} waypoint after a {from:?} waypoint is {distance} away"
        );
    }

    // cSpell:disable
    #[test_case("rybryb", 32; "the example that the puzzle walks through")]
    #[test_case("vrvbvg", 33; "the example with three violet instructions")]
    #[test_case("groovyyoyo", 55; "the example without a blue instruction")]
    #[test_case("roygbvroygbvroygbv", 103; "the pattern three times")]
    // cSpell:enable
    fn rearranged_example_program_travels_the_distance_that_the_puzzle_gives(
        letters: &str,
        distance: usize,
    ) {
        assert_eq!(
            parse(letters).map(|program| total_distance(&rearrange_furthest_first(&program))),
            Ok(distance),
            "the puzzle gives a total distance of {distance} for the rearranged program {letters}"
        );
    }

    // cSpell:disable
    #[test_case("rybryb", "rrbbyy"; "the example that the puzzle walks through")]
    #[test_case("vrvbvg", "rvvvbg"; "the example with three violet instructions")]
    // cSpell:enable
    fn example_program_gets_the_order_that_the_puzzle_gives(letters: &str, rearranged: &str) {
        assert_eq!(
            parse(letters).map(|program| rearrange_furthest_first(&program)),
            parse(rearranged),
            "the puzzle rearranges the program {letters} into {rearranged}"
        );
    }

    // cSpell:disable
    #[test_case("rybryb"; "the example that the puzzle walks through")]
    #[test_case("vrvbvg"; "the example with three violet instructions")]
    #[test_case("groovyyoyo"; "the example without a blue instruction")]
    #[test_case("roygbvroygbvroygbv"; "the pattern three times")]
    #[test_case("boggy"; "a program without a red or a violet instruction")]
    // cSpell:enable
    fn each_rearranged_instruction_is_the_furthest_of_the_unused_instructions(letters: &str) {
        let positions_with_a_further_instruction = parse(letters).map(|program| {
            let rearranged = rearrange_furthest_first(&program);
            once(&START)
                .chain(&rearranged)
                .zip(&rearranged)
                .zip(0..)
                .filter(|&((&robot, &instruction), used)| {
                    rearranged.iter().skip(used).any(|&unused| {
                        robot.distance_to_next(unused) > robot.distance_to_next(instruction)
                    })
                })
                .map(|(_, used)| used)
                .collect::<Vec<usize>>()
        });
        assert_eq!(
            positions_with_a_further_instruction,
            Ok(vec![]),
            "an unused instruction must not take the robot further than the instruction it gets"
        );
    }

    #[test]
    fn an_empty_program_travels_no_distance() {
        assert_eq!(
            parse("").map(|program| total_distance(&program)),
            Ok(0),
            "a robot without instructions stays on its first waypoint"
        );
    }

    #[test_case("ob\n"; "a line feed")]
    #[test_case("ob\r\n"; "a carriage return and a line feed")]
    fn a_line_ending_after_the_program_is_not_an_instruction(input: &str) {
        assert_eq!(
            parse(input),
            Ok(vec![Color::Orange, Color::Blue]),
            "the program has the two instructions before the line ending"
        );
    }

    #[test_case("red", 2, 'e'; "a letter that is not a color")]
    #[test_case("Rob", 1, 'R'; "an uppercase letter")]
    #[test_case("ob vb", 3, ' '; "a space between instructions")]
    #[test_case("ob\nvb", 3, '\n'; "a line ending between instructions")]
    fn a_character_that_is_not_a_color_reports_its_position(
        input: &str,
        position: usize,
        letter: char,
    ) {
        assert_eq!(
            parse(input),
            Err(UnknownColor { position, letter }),
            "character {position} of {input:?} is not a waypoint color"
        );
    }

    #[test]
    fn an_unknown_color_message_names_the_character_and_the_colors() {
        assert_eq!(
            UnknownColor {
                position: 3,
                letter: 'x'
            }
            .to_string(),
            "character 3 is 'x', and the waypoint colors are r, o, y, g, b, and v",
            "the message must say where the character is and which letters are valid"
        );
    }
}
