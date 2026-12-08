use std::cmp::Reverse;
use std::error;
use std::fmt;
use std::fs;
use std::num::ParseIntError;
use std::process::ExitCode;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day1.txt");

#[derive(Clone, Debug, PartialEq, Eq)]
enum Error {
    InvalidId { text: String, source: ParseIntError },
    TooFewIds { distinct: usize },
    AmbiguousCutoff { count: usize },
    Overflow,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidId { text, source } => {
                write!(f, "{text:?} is not an id: {source}")
            }
            Self::TooFewIds { distinct } => {
                write!(f, "need three distinct ids, but the list has {distinct}")
            }
            Self::AmbiguousCutoff { count } => write!(
                f,
                "the third id and the next id in the ranking both appear {count} times"
            ),
            Self::Overflow => write!(f, "the product does not fit in a u64"),
        }
    }
}

impl error::Error for Error {}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Tally {
    count: usize,
    id: u64,
}

fn parse_ids(input: &str) -> Result<Vec<u64>, Error> {
    input
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(|line| {
            line.parse().map_err(|source| Error::InvalidId {
                text: line.to_owned(),
                source,
            })
        })
        .collect()
}

fn tally_ids(mut ids: Vec<u64>) -> Vec<Tally> {
    ids.sort_unstable();
    let mut tallies: Vec<Tally> = ids
        .chunk_by(|left, right| left == right)
        .filter_map(|run| {
            run.first().map(|&id| Tally {
                count: run.len(),
                id,
            })
        })
        .collect();
    tallies.sort_unstable_by_key(|&tally| Reverse(tally));
    tallies
}

fn product_of_three(ranked: [&Tally; 3], next: Option<&Tally>) -> Result<u64, Error> {
    let [first, second, third] = ranked;
    if let Some(rival) = next.filter(|candidate| candidate.count == third.count) {
        return Err(Error::AmbiguousCutoff { count: rival.count });
    }
    first
        .id
        .checked_mul(second.id)
        .and_then(|product| product.checked_mul(third.id))
        .ok_or(Error::Overflow)
}

fn part_one(input: &str) -> Result<u64, Error> {
    let tallies = tally_ids(parse_ids(input)?);
    let [first, second, third, rest @ ..] = tallies.as_slice() else {
        return Err(Error::TooFewIds {
            distinct: tallies.len(),
        });
    };
    product_of_three([first, second, third], rest.first())
}

fn part_two(input: &str) -> Result<u64, Error> {
    let tallies = tally_ids(parse_ids(input)?);
    let [rest @ .., third, second, first] = tallies.as_slice() else {
        return Err(Error::TooFewIds {
            distinct: tallies.len(),
        });
    };
    product_of_three([first, second, third], rest.last())
}

fn run() -> Result<(u64, u64), Box<dyn error::Error>> {
    let input = fs::read_to_string(INPUT_PATH)
        .map_err(|source| format!("save the puzzle input to 2026/inputs/day1.txt: {source}"))?;
    Ok((part_one(&input)?, part_two(&input)?))
}

fn main() -> ExitCode {
    match run() {
        Ok((one, two)) => {
            println!("{one}");
            println!("{two}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Error, part_one, part_two};

    const EXAMPLE: &str =
        "57\n57\n55\n57\n76\n78\n57\n45\n43\n78\n43\n76\n43\n78\n57\n45\n57\n76\n43\n43\n76\n";

    #[test]
    fn part_one_solves_the_example() {
        assert_eq!(part_one(EXAMPLE), Ok(186_276), "76 * 57 * 43");
    }

    #[test]
    fn part_one_ignores_blank_lines_and_padding() {
        let padded = format!("\n  {}\n\n", EXAMPLE.replace('\n', "  \n\n"));
        assert_eq!(part_one(&padded), Ok(186_276), "blank lines must not count");
    }

    #[test]
    fn part_one_rejects_a_line_that_is_not_an_id() {
        assert!(
            matches!(part_one("12\nabc\n"), Err(Error::InvalidId { .. })),
            "abc is not an id"
        );
    }

    #[test]
    fn part_one_needs_three_distinct_ids() {
        assert_eq!(
            part_one("1\n1\n2\n"),
            Err(Error::TooFewIds { distinct: 2 }),
            "two distinct ids are too few"
        );
    }

    #[test]
    fn part_one_rejects_a_tie_for_third_place() {
        assert_eq!(
            part_one("1\n1\n1\n2\n2\n3\n4\n"),
            Err(Error::AmbiguousCutoff { count: 1 }),
            "3 and 4 both appear once"
        );
    }

    #[test]
    fn part_one_accepts_a_tie_inside_the_top_three() {
        assert_eq!(
            part_one("1\n1\n2\n2\n3\n3\n4\n"),
            Ok(6),
            "1, 2 and 3 beat 4, whatever their order"
        );
    }

    #[test]
    fn part_one_reports_an_overflowing_product() {
        let ids = "18446744073709551615\n18446744073709551614\n18446744073709551613\n";
        assert_eq!(
            part_one(ids),
            Err(Error::Overflow),
            "the product exceeds a u64"
        );
    }

    #[test]
    fn part_two_solves_the_example() {
        assert_eq!(part_two(EXAMPLE), Ok(193_050), "55 * 45 * 78");
    }

    #[test]
    fn part_two_needs_three_distinct_ids() {
        assert_eq!(
            part_two("1\n1\n2\n"),
            Err(Error::TooFewIds { distinct: 2 }),
            "two distinct ids are too few"
        );
    }

    #[test]
    fn part_two_rejects_a_tie_for_third_least_common() {
        let ids = "1\n2\n2\n3\n3\n3\n4\n4\n4\n";
        assert_eq!(
            part_two(ids),
            Err(Error::AmbiguousCutoff { count: 3 }),
            "3 and 4 both appear three times"
        );
        assert_eq!(
            part_one(ids),
            Ok(24),
            "part one keeps 4, 3 and 2: the tie between 3 and 4 is inside the top three"
        );
    }

    #[test]
    fn part_two_accepts_a_tie_inside_the_least_common_three() {
        assert_eq!(
            part_two("1\n2\n3\n4\n4\n"),
            Ok(6),
            "1, 2 and 3 appear once, and 4 appears twice"
        );
    }

    #[test]
    fn part_two_reports_an_overflowing_product() {
        let ids = "18446744073709551615\n18446744073709551614\n18446744073709551613\n5\n5\n";
        assert_eq!(
            part_two(ids),
            Err(Error::Overflow),
            "the product exceeds a u64"
        );
    }
}
