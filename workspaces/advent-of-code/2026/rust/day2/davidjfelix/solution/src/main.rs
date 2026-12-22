use std::fs;

use chumsky::Parser;
use chumsky::error::Rich;
use chumsky::extra;
use chumsky::primitive::{choice, just};

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day2.txt");

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Symbol {
    Red,
    Orange,
    Yellow,
    Green,
    Blue,
    Violet,
}

fn symbol_parser<'src>() -> impl Parser<'src, &'src str, Symbol, extra::Err<Rich<'src, char>>> {
    choice((
        just('r').to(Symbol::Red),
        just('o').to(Symbol::Orange),
        just('y').to(Symbol::Yellow),
        just('g').to(Symbol::Green),
        just('b').to(Symbol::Blue),
        just('v').to(Symbol::Violet),
    ))
}

fn part_one(_input: &str) -> Result<u64, String> {
    Err(String::from("part one is not solved yet"))
}

fn part_two(_input: &str) -> Result<u64, String> {
    Err(String::from("part two is not solved yet"))
}

fn main() -> Result<(), String> {
    let input = fs::read_to_string(INPUT_PATH)
        .map_err(|error| format!("save the puzzle input to 2026/inputs/day2.txt: {error}"))?;
    println!("{}", part_one(&input)?);
    println!("{}", part_two(&input)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use chumsky::Parser;
    use test_case::test_case;

    use super::{Symbol, part_one, part_two, symbol_parser};

    const EXAMPLE: &str = "";

    #[test_case("r", Symbol::Red; "r is red")]
    #[test_case("o", Symbol::Orange; "o is orange")]
    #[test_case("y", Symbol::Yellow; "y is yellow")]
    #[test_case("g", Symbol::Green; "g is green")]
    #[test_case("b", Symbol::Blue; "b is blue")]
    #[test_case("v", Symbol::Violet; "v is violet")]
    fn symbol_parser_reads_a_letter(input: &str, expected: Symbol) {
        assert_eq!(
            symbol_parser().parse(input).into_result().ok(),
            Some(expected),
            "symbol of {input:?}"
        );
    }

    #[test_case(""; "empty input")]
    #[test_case("x"; "unknown letter")]
    #[test_case("7"; "digit")]
    fn symbol_parser_rejects(input: &str) {
        assert_eq!(
            symbol_parser().parse(input).into_result().ok(),
            None,
            "{input:?} must not parse"
        );
    }

    #[test]
    #[ignore = "paste the puzzle example into EXAMPLE and set the expected answer"]
    fn part_one_solves_the_example() {
        assert_eq!(part_one(EXAMPLE), Ok(0));
    }

    #[test]
    #[ignore = "paste the puzzle example into EXAMPLE and set the expected answer"]
    fn part_two_solves_the_example() {
        assert_eq!(part_two(EXAMPLE), Ok(0));
    }
}
