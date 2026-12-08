use std::cmp::Reverse;
use std::env;
use std::error::Error;
use std::fmt::{self, Display, Formatter};
use std::fs;
use std::io;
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
                "more than one ID is third most common ({count} each), so the top three are ambiguous"
            ),
            Self::ProductOverflow => write!(f, "the product of the top three IDs overflows u64"),
        }
    }
}

impl Error for SolveError {}

#[derive(Debug)]
enum RunError {
    Read { path: PathBuf, source: io::Error },
    Solve(SolveError),
}

impl Display for RunError {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::Read { path, source } => write!(f, "cannot read {}: {source}", path.display()),
            Self::Solve(error) => write!(f, "{error}"),
        }
    }
}

impl Error for RunError {}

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
    let mut tallies: Vec<Tally> = ids
        .chunk_by(|left, right| left == right)
        .filter_map(|group| {
            group.first().map(|&id| Tally {
                id,
                count: group.len(),
            })
        })
        .collect();
    tallies.sort_unstable_by_key(|tally| Reverse(tally.count));
    tallies
}

fn top_three(tallies: &[Tally]) -> Result<[Id; 3], SolveError> {
    match tallies {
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
            distinct: tallies.len(),
        }),
    }
}

fn product(ids: [Id; 3]) -> Result<u64, SolveError> {
    ids.iter()
        .try_fold(1_u64, |acc, &Id(value)| acc.checked_mul(value))
        .ok_or(SolveError::ProductOverflow)
}

fn solve(input: &str) -> Result<u64, SolveError> {
    let tallies = tally(parse_ids(input)?);
    product(top_three(&tallies)?)
}

fn input_path() -> PathBuf {
    env::args_os().nth(1).map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../inputs/day1.txt"),
        PathBuf::from,
    )
}

fn run(path: PathBuf) -> Result<u64, RunError> {
    let input = fs::read_to_string(&path).map_err(|source| RunError::Read { path, source })?;
    solve(&input).map_err(RunError::Solve)
}

fn main() -> ExitCode {
    match run(input_path()) {
        Ok(answer) => {
            println!("{answer}");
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
    use test_case::test_case;

    use super::{SolveError, solve};

    const EXAMPLE: &str = include_str!("../fixtures/example.txt");

    #[test]
    fn example_multiplies_57_43_and_76() {
        assert_eq!(solve(EXAMPLE), Ok(186_276), "57 * 43 * 76");
    }

    #[test_case("5\n5\n6\n6\n7\n7\n8\n", 210 ; "a tie inside the top three")]
    #[test_case("2\r\n2\r\n3\r\n3\r\n5\r\n", 30 ; "CRLF line endings")]
    #[test_case("\n 2 \n2\n\n3\n5\n\n", 30 ; "blank lines and spaces")]
    #[test_case("4294967296\n4294967295\n1\n", 18_446_744_069_414_584_320 ; "a product near u64 max")]
    fn solve_returns_the_product(input: &str, expected: u64) {
        assert_eq!(solve(input), Ok(expected), "product of the top three");
    }

    #[test_case("", SolveError::TooFewDistinctIds { distinct: 0 } ; "an empty list")]
    #[test_case("1\n2\n1\n", SolveError::TooFewDistinctIds { distinct: 2 } ; "two distinct IDs")]
    #[test_case("1\n1\n1\n2\n2\n3\n4\n", SolveError::TiedForThird { count: 1 } ; "a tie for third")]
    #[test_case("4294967296\n4294967297\n2\n", SolveError::ProductOverflow ; "a product past u64 max")]
    fn solve_rejects(input: &str, expected: SolveError) {
        assert_eq!(solve(input), Err(expected), "the error for the list");
    }

    #[test_case("57\nabc\n", 2, "abc" ; "letters")]
    #[test_case("57\n-1\n", 2, "-1" ; "a negative number")]
    #[test_case("1.5\n", 1, "1.5" ; "a decimal")]
    fn solve_rejects_a_line_that_is_not_an_id(
        input: &str,
        expected_line: usize,
        expected_text: &str,
    ) {
        assert!(
            matches!(
                solve(input),
                Err(SolveError::InvalidId { line, text, .. })
                    if line == expected_line && text == expected_text
            ),
            "the error names the line and its text"
        );
    }
}
