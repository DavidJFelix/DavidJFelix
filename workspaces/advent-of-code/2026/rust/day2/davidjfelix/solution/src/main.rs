use std::collections::HashMap;
use std::fs;
use std::iter;

use chumsky::IterParser;
use chumsky::Parser;
use chumsky::error::Rich;
use chumsky::extra;
use chumsky::primitive::{choice, just};
use eyre::{Result, WrapErr, eyre};

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day2.txt");
const INITIAL_POSITION: WaypointColor = WaypointColor::Red;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum WaypointColor {
    Red,
    Orange,
    Yellow,
    Green,
    Blue,
    Violet,
}

impl WaypointColor {
    const fn calc_next_waypoint_color_distance(self, next: Self) -> u64 {
        match self {
            Self::Red => match next {
                Self::Red => 6,
                Self::Orange => 1,
                Self::Yellow => 2,
                Self::Green => 3,
                Self::Blue => 4,
                Self::Violet => 5,
            },
            Self::Orange => match next {
                Self::Red => 5,
                Self::Orange => 6,
                Self::Yellow => 1,
                Self::Green => 2,
                Self::Blue => 3,
                Self::Violet => 4,
            },
            Self::Yellow => match next {
                Self::Red => 4,
                Self::Orange => 5,
                Self::Yellow => 6,
                Self::Green => 1,
                Self::Blue => 2,
                Self::Violet => 3,
            },
            Self::Green => match next {
                Self::Red => 3,
                Self::Orange => 4,
                Self::Yellow => 5,
                Self::Green => 6,
                Self::Blue => 1,
                Self::Violet => 2,
            },
            Self::Blue => match next {
                Self::Red => 2,
                Self::Orange => 3,
                Self::Yellow => 4,
                Self::Green => 5,
                Self::Blue => 6,
                Self::Violet => 1,
            },
            Self::Violet => match next {
                Self::Red => 1,
                Self::Orange => 2,
                Self::Yellow => 3,
                Self::Green => 4,
                Self::Blue => 5,
                Self::Violet => 6,
            },
        }
    }
}

fn waypoint_color_parser<'src>()
-> impl Parser<'src, &'src str, WaypointColor, extra::Err<Rich<'src, char>>> {
    choice((
        just('r').to(WaypointColor::Red),
        just('o').to(WaypointColor::Orange),
        just('y').to(WaypointColor::Yellow),
        just('g').to(WaypointColor::Green),
        just('b').to(WaypointColor::Blue),
        just('v').to(WaypointColor::Violet),
    ))
}

fn waypoint_instructions_parser<'src>()
-> impl Parser<'src, &'src str, Vec<WaypointColor>, extra::Err<Rich<'src, char>>> {
    waypoint_color_parser().padded().repeated().collect()
}

fn parse(input: &str) -> Result<Vec<WaypointColor>> {
    waypoint_instructions_parser()
        .parse(input)
        .into_result()
        .map_err(|errors| {
            eyre!(
                "parse waypoint instructions: {}",
                errors
                    .iter()
                    .map(ToString::to_string)
                    .collect::<Vec<_>>()
                    .join("; ")
            )
        })
}

fn calc_distance_traveled(initial_position: WaypointColor, instructions: &[WaypointColor]) -> u64 {
    iter::once(initial_position)
        .chain(instructions.iter().copied())
        .zip(instructions.iter().copied())
        .map(|(current, next)| current.calc_next_waypoint_color_distance(next))
        .sum()
}

fn part_one(input: &str) -> Result<u64> {
    parse(input).map(|instructions| calc_distance_traveled(INITIAL_POSITION, &instructions))
}

fn reduce_program_to_waypoint_color_counts(
    program: &[WaypointColor],
) -> HashMap<WaypointColor, usize> {
    program.iter().fold(
        HashMap::new(),
        |mut waypoint_color_counts: HashMap<WaypointColor, usize>, waypoint_color| {
            waypoint_color_counts
                .entry(*waypoint_color)
                .and_modify(|count| *count = count.saturating_add(1))
                .or_insert(1);
            waypoint_color_counts
        },
    )
}

const fn get_new_waypoint_order(initial_position: WaypointColor) -> [WaypointColor; 6] {
    match initial_position {
        WaypointColor::Red => [
            WaypointColor::Red,
            WaypointColor::Violet,
            WaypointColor::Blue,
            WaypointColor::Green,
            WaypointColor::Yellow,
            WaypointColor::Orange,
        ],
        WaypointColor::Orange => [
            WaypointColor::Orange,
            WaypointColor::Red,
            WaypointColor::Violet,
            WaypointColor::Blue,
            WaypointColor::Green,
            WaypointColor::Yellow,
        ],
        WaypointColor::Yellow => [
            WaypointColor::Yellow,
            WaypointColor::Orange,
            WaypointColor::Red,
            WaypointColor::Violet,
            WaypointColor::Blue,
            WaypointColor::Green,
        ],
        WaypointColor::Green => [
            WaypointColor::Green,
            WaypointColor::Yellow,
            WaypointColor::Orange,
            WaypointColor::Red,
            WaypointColor::Violet,
            WaypointColor::Blue,
        ],
        WaypointColor::Blue => [
            WaypointColor::Blue,
            WaypointColor::Green,
            WaypointColor::Yellow,
            WaypointColor::Orange,
            WaypointColor::Red,
            WaypointColor::Violet,
        ],
        WaypointColor::Violet => [
            WaypointColor::Violet,
            WaypointColor::Blue,
            WaypointColor::Green,
            WaypointColor::Yellow,
            WaypointColor::Orange,
            WaypointColor::Red,
        ],
    }
}

fn get_longest_program(
    program: &[WaypointColor],
    initial_position: WaypointColor,
) -> Vec<WaypointColor> {
    let waypoint_color_counts = reduce_program_to_waypoint_color_counts(program);
    get_new_waypoint_order(initial_position)
        .into_iter()
        .flat_map(|waypoint_color| {
            iter::repeat_n(
                waypoint_color,
                waypoint_color_counts
                    .get(&waypoint_color)
                    .copied()
                    .unwrap_or(0),
            )
        })
        .collect()
}

fn part_two(input: &str) -> Result<u64> {
    parse(input).map(|program| {
        calc_distance_traveled(
            INITIAL_POSITION,
            &get_longest_program(&program, INITIAL_POSITION),
        )
    })
}

fn main() -> Result<()> {
    let input =
        fs::read_to_string(INPUT_PATH).wrap_err("save the puzzle input to 2026/inputs/day2.txt")?;
    println!("{}", part_one(&input)?);
    println!("{}", part_two(&input)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use chumsky::Parser;
    use test_case::test_case;

    use super::{
        WaypointColor, calc_distance_traveled, get_longest_program, get_new_waypoint_order, parse,
        part_one, part_two, reduce_program_to_waypoint_color_counts, waypoint_color_parser,
    };

    const EXAMPLE: &str = "";

    #[test_case("r", WaypointColor::Red; "r is red")]
    #[test_case("o", WaypointColor::Orange; "o is orange")]
    #[test_case("y", WaypointColor::Yellow; "y is yellow")]
    #[test_case("g", WaypointColor::Green; "g is green")]
    #[test_case("b", WaypointColor::Blue; "b is blue")]
    #[test_case("v", WaypointColor::Violet; "v is violet")]
    fn waypoint_color_parser_reads_a_letter(input: &str, expected: WaypointColor) {
        assert_eq!(
            waypoint_color_parser().parse(input).into_result().ok(),
            Some(expected),
            "waypoint color of {input:?}"
        );
    }

    #[test_case(""; "empty input")]
    #[test_case("x"; "unknown letter")]
    #[test_case("7"; "digit")]
    fn waypoint_color_parser_rejects(input: &str) {
        assert_eq!(
            waypoint_color_parser().parse(input).into_result().ok(),
            None,
            "{input:?} must not parse"
        );
    }

    const WAYPOINT_COLORS: [WaypointColor; 6] = [
        WaypointColor::Red,
        WaypointColor::Orange,
        WaypointColor::Yellow,
        WaypointColor::Green,
        WaypointColor::Blue,
        WaypointColor::Violet,
    ];

    #[test_case(WaypointColor::Red, [6, 1, 2, 3, 4, 5]; "from red")]
    #[test_case(WaypointColor::Orange, [5, 6, 1, 2, 3, 4]; "from orange")]
    #[test_case(WaypointColor::Yellow, [4, 5, 6, 1, 2, 3]; "from yellow")]
    #[test_case(WaypointColor::Green, [3, 4, 5, 6, 1, 2]; "from green")]
    #[test_case(WaypointColor::Blue, [2, 3, 4, 5, 6, 1]; "from blue")]
    #[test_case(WaypointColor::Violet, [1, 2, 3, 4, 5, 6]; "from violet")]
    fn calc_next_waypoint_color_distance_to_each_color(color: WaypointColor, expected: [u64; 6]) {
        assert_eq!(
            WAYPOINT_COLORS.map(|next| color.calc_next_waypoint_color_distance(next)),
            expected,
            "distances from {color:?} to {WAYPOINT_COLORS:?}"
        );
    }

    #[test_case("", &[]; "empty input")]
    #[test_case("g", &[WaypointColor::Green]; "one instruction")]
    #[test_case("roy", &[WaypointColor::Red, WaypointColor::Orange, WaypointColor::Yellow]; "red to yellow")]
    #[test_case("gbv", &[WaypointColor::Green, WaypointColor::Blue, WaypointColor::Violet]; "green to violet")]
    #[test_case("vvr", &[WaypointColor::Violet, WaypointColor::Violet, WaypointColor::Red]; "repeated color")]
    #[test_case("by\n", &[WaypointColor::Blue, WaypointColor::Yellow]; "trailing newline")]
    #[test_case(" b\ty\r\ng ", &[WaypointColor::Blue, WaypointColor::Yellow, WaypointColor::Green]; "whitespace between instructions")]
    fn parse_reads_waypoint_instructions(input: &str, expected: &[WaypointColor]) {
        assert_eq!(
            parse(input).ok().as_deref(),
            Some(expected),
            "waypoint instructions of {input:?}"
        );
    }

    #[test_case("x"; "unknown letter")]
    #[test_case("roxy"; "unknown letter between instructions")]
    #[test_case("r,o"; "comma between instructions")]
    #[test_case("r1"; "digit after an instruction")]
    fn parse_rejects(input: &str) {
        assert_eq!(parse(input).ok(), None, "{input:?} must not parse");
    }

    #[test]
    fn parse_error_says_what_failed() {
        let message = parse("rx").err().map(|error| error.to_string());
        assert_eq!(
            message
                .as_deref()
                .map(|text| text.starts_with("parse waypoint instructions: ")),
            Some(true),
            "{message:?} must say that waypoint instructions failed to parse"
        );
    }

    #[test_case(WaypointColor::Red, &[], 0; "no instructions")]
    #[test_case(WaypointColor::Red, &[WaypointColor::Orange], 1; "one step from the initial position")]
    #[test_case(WaypointColor::Red, &[WaypointColor::Red], 6; "same color as the initial position")]
    #[test_case(WaypointColor::Orange, &[WaypointColor::Red], 5; "initial position other than red")]
    #[test_case(WaypointColor::Red, &[WaypointColor::Green, WaypointColor::Green], 9; "3 then 6 for a repeated color")]
    #[test_case(WaypointColor::Red, &[WaypointColor::Violet, WaypointColor::Red], 6; "5 then 1 past violet")]
    #[test_case(WaypointColor::Red, &[WaypointColor::Blue, WaypointColor::Orange, WaypointColor::Yellow], 8; "4 then 3 then 1")]
    #[test_case(WaypointColor::Red, &WAYPOINT_COLORS, 11; "6 then five single steps")]
    fn calc_distance_traveled_sums_each_step(
        initial_position: WaypointColor,
        instructions: &[WaypointColor],
        expected: u64,
    ) {
        assert_eq!(
            calc_distance_traveled(initial_position, instructions),
            expected,
            "distance from {initial_position:?} through {instructions:?}"
        );
    }

    #[test_case("", 0; "empty input")]
    #[test_case("o", 1; "starts from red")]
    #[test_case("r", 6; "red from red")]
    #[test_case("bg\nv\n", 11; "4 then 5 then 2")]
    fn part_one_sums_the_distance_from_red(input: &str, expected: u64) {
        assert_eq!(
            part_one(input).ok(),
            Some(expected),
            "part one of {input:?}"
        );
    }

    #[test]
    fn part_one_rejects_an_unknown_letter() {
        assert_eq!(part_one("rox").ok(), None, "\"rox\" must not parse");
    }

    #[test]
    #[ignore = "paste the puzzle example into EXAMPLE and set the expected answer"]
    fn part_one_solves_the_example() {
        assert_eq!(part_one(EXAMPLE).ok(), Some(0), "part one of the example");
    }

    #[test_case(&[], &[]; "empty program")]
    #[test_case(&[WaypointColor::Green], &[(WaypointColor::Green, 1)]; "one instruction")]
    #[test_case(&[WaypointColor::Blue, WaypointColor::Blue, WaypointColor::Blue], &[(WaypointColor::Blue, 3)]; "one color three times")]
    #[test_case(
        &[WaypointColor::Red, WaypointColor::Orange, WaypointColor::Red, WaypointColor::Violet, WaypointColor::Red],
        &[(WaypointColor::Red, 3), (WaypointColor::Orange, 1), (WaypointColor::Violet, 1)];
        "mixed colors"
    )]
    #[test_case(
        &WAYPOINT_COLORS,
        &[
            (WaypointColor::Red, 1),
            (WaypointColor::Orange, 1),
            (WaypointColor::Yellow, 1),
            (WaypointColor::Green, 1),
            (WaypointColor::Blue, 1),
            (WaypointColor::Violet, 1),
        ];
        "every color once"
    )]
    fn reduce_program_to_waypoint_color_counts_counts_each_color(
        program: &[WaypointColor],
        expected: &[(WaypointColor, usize)],
    ) {
        assert_eq!(
            reduce_program_to_waypoint_color_counts(program),
            expected.iter().copied().collect::<HashMap<_, _>>(),
            "waypoint color counts of {program:?}"
        );
    }

    #[test_case(
        WaypointColor::Red,
        [WaypointColor::Red, WaypointColor::Violet, WaypointColor::Blue, WaypointColor::Green, WaypointColor::Yellow, WaypointColor::Orange];
        "from red"
    )]
    #[test_case(
        WaypointColor::Orange,
        [WaypointColor::Orange, WaypointColor::Red, WaypointColor::Violet, WaypointColor::Blue, WaypointColor::Green, WaypointColor::Yellow];
        "from orange"
    )]
    #[test_case(
        WaypointColor::Yellow,
        [WaypointColor::Yellow, WaypointColor::Orange, WaypointColor::Red, WaypointColor::Violet, WaypointColor::Blue, WaypointColor::Green];
        "from yellow"
    )]
    #[test_case(
        WaypointColor::Green,
        [WaypointColor::Green, WaypointColor::Yellow, WaypointColor::Orange, WaypointColor::Red, WaypointColor::Violet, WaypointColor::Blue];
        "from green"
    )]
    #[test_case(
        WaypointColor::Blue,
        [WaypointColor::Blue, WaypointColor::Green, WaypointColor::Yellow, WaypointColor::Orange, WaypointColor::Red, WaypointColor::Violet];
        "from blue"
    )]
    #[test_case(
        WaypointColor::Violet,
        [WaypointColor::Violet, WaypointColor::Blue, WaypointColor::Green, WaypointColor::Yellow, WaypointColor::Orange, WaypointColor::Red];
        "from violet"
    )]
    fn get_new_waypoint_order_starts_at_the_initial_position_and_reverses(
        initial_position: WaypointColor,
        expected: [WaypointColor; 6],
    ) {
        assert_eq!(
            get_new_waypoint_order(initial_position),
            expected,
            "new waypoint order from {initial_position:?}"
        );
    }

    #[test_case(WaypointColor::Red; "from red")]
    #[test_case(WaypointColor::Orange; "from orange")]
    #[test_case(WaypointColor::Yellow; "from yellow")]
    #[test_case(WaypointColor::Green; "from green")]
    #[test_case(WaypointColor::Blue; "from blue")]
    #[test_case(WaypointColor::Violet; "from violet")]
    fn get_new_waypoint_order_takes_the_longest_step_between_colors(
        initial_position: WaypointColor,
    ) {
        assert_eq!(
            calc_distance_traveled(initial_position, &get_new_waypoint_order(initial_position)),
            31,
            "6 to stay on {initial_position:?}, then five steps of 5"
        );
    }

    #[test_case(&[], WaypointColor::Red, &[]; "empty program")]
    #[test_case(
        &[WaypointColor::Orange, WaypointColor::Red, WaypointColor::Violet],
        WaypointColor::Red,
        &[WaypointColor::Red, WaypointColor::Violet, WaypointColor::Orange];
        "one of each from red"
    )]
    #[test_case(
        &[WaypointColor::Orange, WaypointColor::Red, WaypointColor::Violet],
        WaypointColor::Yellow,
        &[WaypointColor::Orange, WaypointColor::Red, WaypointColor::Violet];
        "one of each from yellow"
    )]
    #[test_case(
        &[WaypointColor::Orange, WaypointColor::Red, WaypointColor::Orange, WaypointColor::Blue, WaypointColor::Red],
        WaypointColor::Red,
        &[WaypointColor::Red, WaypointColor::Red, WaypointColor::Blue, WaypointColor::Orange, WaypointColor::Orange];
        "repeated colors stay together"
    )]
    #[test_case(
        &[WaypointColor::Green, WaypointColor::Yellow, WaypointColor::Green],
        WaypointColor::Red,
        &[WaypointColor::Green, WaypointColor::Green, WaypointColor::Yellow];
        "program without the initial color"
    )]
    #[test_case(
        &WAYPOINT_COLORS,
        WaypointColor::Blue,
        &[WaypointColor::Blue, WaypointColor::Green, WaypointColor::Yellow, WaypointColor::Orange, WaypointColor::Red, WaypointColor::Violet];
        "every color from blue"
    )]
    fn get_longest_program_orders_the_program_by_the_new_waypoint_order(
        program: &[WaypointColor],
        initial_position: WaypointColor,
        expected: &[WaypointColor],
    ) {
        assert_eq!(
            get_longest_program(program, initial_position),
            expected,
            "longest program of {program:?} from {initial_position:?}"
        );
    }

    #[test_case("", 0; "empty input")]
    #[test_case("o", 1; "one instruction keeps its distance")]
    #[test_case("r", 6; "red from red")]
    #[test_case("orv", 13; "6 then 5 then 2")]
    #[test_case("bg\nv\n", 15; "three steps of 5")]
    #[test_case("oro\nbr\n", 25; "6 then 6 then 4 then 3 then 6")]
    fn part_two_sums_the_longest_program_from_red(input: &str, expected: u64) {
        assert_eq!(
            part_two(input).ok(),
            Some(expected),
            "part two of {input:?}"
        );
    }

    #[test]
    fn part_two_rejects_an_unknown_letter() {
        assert_eq!(part_two("rox").ok(), None, "\"rox\" must not parse");
    }

    #[test]
    #[ignore = "paste the puzzle example into EXAMPLE and set the expected answer"]
    fn part_two_solves_the_example() {
        assert_eq!(part_two(EXAMPLE).ok(), Some(0), "part two of the example");
    }
}
