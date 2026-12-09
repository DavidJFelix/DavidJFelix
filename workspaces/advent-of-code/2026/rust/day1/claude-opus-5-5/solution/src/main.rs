use std::cmp::Reverse;
use std::env;
use std::error::Error;
use std::fmt::{self, Display, Formatter};
use std::fs;
use std::num::ParseIntError;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Id(u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Tally {
    id: Id,
    count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Pick {
    MostCommon,
    LeastCommon,
}

const PARTS: [(&str, Pick); 2] = [
    ("Part one", Pick::MostCommon),
    ("Part two", Pick::LeastCommon),
];

#[derive(Debug, Clone, PartialEq, Eq)]
enum SolveError {
    InvalidId {
        line: usize,
        text: String,
        source: ParseIntError,
    },
    TooFewDistinctIds {
        distinct: usize,
    },
    TiedForThird {
        count: usize,
    },
    ProductOverflow,
}

impl Display for SolveError {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidId { line, text, source } => {
                write!(f, "line {line}: {text:?} is not an ID number: {source}")
            }
            Self::TooFewDistinctIds { distinct } => {
                write!(f, "the list has {distinct} distinct IDs, but needs 3")
            }
            Self::TiedForThird { count } => write!(
                f,
                "more than one ID is in third place ({count} each), so the three IDs are ambiguous"
            ),
            Self::ProductOverflow => write!(f, "the product of the three IDs overflows u64"),
        }
    }
}

impl Error for SolveError {}

fn parse_ids(input: &str) -> Result<Vec<Id>, SolveError> {
    (1..)
        .zip(input.lines())
        .map(|(line, text)| (line, text.trim()))
        .filter(|&(_, text)| !text.is_empty())
        .map(|(line, text)| {
            text.parse()
                .map(Id)
                .map_err(|source| SolveError::InvalidId {
                    line,
                    text: text.to_owned(),
                    source,
                })
        })
        .collect()
}

fn tally(mut ids: Vec<Id>) -> Vec<Tally> {
    ids.sort_unstable();
    ids.chunk_by(|left, right| left == right)
        .filter_map(|group| {
            group.first().map(|&id| Tally {
                id,
                count: group.len(),
            })
        })
        .collect()
}

fn rank(mut tallies: Vec<Tally>, pick: Pick) -> Vec<Tally> {
    match pick {
        Pick::MostCommon => tallies.sort_unstable_by_key(|tally| Reverse(tally.count)),
        Pick::LeastCommon => tallies.sort_unstable_by_key(|tally| tally.count),
    }
    tallies
}

fn first_three(ranked: &[Tally]) -> Result<[Id; 3], SolveError> {
    match ranked {
        [first, second, third, rest @ ..] => {
            if rest
                .first()
                .is_some_and(|fourth| fourth.count == third.count)
            {
                Err(SolveError::TiedForThird { count: third.count })
            } else {
                Ok([first.id, second.id, third.id])
            }
        }
        [] | [_] | [_, _] => Err(SolveError::TooFewDistinctIds {
            distinct: ranked.len(),
        }),
    }
}

fn product(ids: [Id; 3]) -> Result<u64, SolveError> {
    ids.iter()
        .try_fold(1_u64, |acc, &Id(value)| acc.checked_mul(value))
        .ok_or(SolveError::ProductOverflow)
}

fn solve(input: &str, pick: Pick) -> Result<u64, SolveError> {
    let ranked = rank(tally(parse_ids(input)?), pick);
    product(first_three(&ranked)?)
}

fn input_path() -> PathBuf {
    env::args_os().nth(1).map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../inputs/day1.txt"),
        PathBuf::from,
    )
}

fn report(input: &str) -> ExitCode {
    let answers = PARTS.map(|(part, pick)| (part, solve(input, pick)));
    for (part, answer) in &answers {
        match answer {
            Ok(product) => println!("{part}: {product}"),
            Err(error) => eprintln!("{part}: {error}"),
        }
    }
    if answers.iter().all(|(_, answer)| answer.is_ok()) {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

fn main() -> ExitCode {
    let path = input_path();
    fs::read_to_string(&path).map_or_else(
        |error| {
            eprintln!("cannot read {}: {error}", path.display());
            ExitCode::FAILURE
        },
        |input| report(&input),
    )
}

#[cfg(test)]
mod tests {
    use test_case::test_case;

    use super::{Pick, SolveError, parse_ids, solve};

    const EXAMPLE: &str = include_str!("../fixtures/example.txt");

    #[test_case(EXAMPLE, &[Ok(186_276), Ok(193_050)] ; "the example")]
    #[test_case("5\n5\n6\n6\n7\n7\n8\n", &[Ok(210), Err(SolveError::TiedForThird { count: 2 })] ; "a tie inside the most common three")]
    #[test_case("5\n6\n7\n8\n8\n", &[Err(SolveError::TiedForThird { count: 1 }), Ok(210)] ; "a tie inside the least common three")]
    #[test_case("1\n1\n1\n2\n2\n3\n4\n", &[Err(SolveError::TiedForThird { count: 1 }), Ok(24)] ; "a tie for third most common")]
    #[test_case("1\n2\n3\n3\n4\n4\n5\n5\n5\n", &[Ok(60), Err(SolveError::TiedForThird { count: 2 })] ; "a tie for third least common")]
    #[test_case("2\r\n2\r\n3\r\n3\r\n5\r\n", &[Ok(30), Ok(30)] ; "CRLF line endings")]
    #[test_case("\n 2 \n2\n\n3\n5\n\n", &[Ok(30), Ok(30)] ; "blank lines and spaces")]
    #[test_case("4294967296\n4294967295\n1\n", &[Ok(18_446_744_069_414_584_320), Ok(18_446_744_069_414_584_320)] ; "a product near u64 max")]
    #[test_case("4294967296\n4294967297\n2\n", &[Err(SolveError::ProductOverflow), Err(SolveError::ProductOverflow)] ; "a product past u64 max")]
    #[test_case("", &[Err(SolveError::TooFewDistinctIds { distinct: 0 }), Err(SolveError::TooFewDistinctIds { distinct: 0 })] ; "an empty list")]
    #[test_case("1\n2\n1\n", &[Err(SolveError::TooFewDistinctIds { distinct: 2 }), Err(SolveError::TooFewDistinctIds { distinct: 2 })] ; "two distinct IDs")]
    fn solve_both_parts(input: &str, expected: &[Result<u64, SolveError>; 2]) {
        assert_eq!(
            &[Pick::MostCommon, Pick::LeastCommon].map(|pick| solve(input, pick)),
            expected,
            "part one, then part two"
        );
    }

    #[test_case("57\nabc\n", 2, "abc" ; "letters")]
    #[test_case("57\n-1\n", 2, "-1" ; "a negative number")]
    #[test_case("1.5\n", 1, "1.5" ; "a decimal")]
    fn parse_ids_rejects_a_line_that_is_not_an_id(
        input: &str,
        expected_line: usize,
        expected_text: &str,
    ) {
        assert!(
            matches!(
                parse_ids(input),
                Err(SolveError::InvalidId { line, text, .. })
                    if line == expected_line && text == expected_text
            ),
            "the error names the line and its text"
        );
    }
}
