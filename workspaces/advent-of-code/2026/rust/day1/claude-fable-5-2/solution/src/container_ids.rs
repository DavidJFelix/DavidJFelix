use std::cmp::Reverse;
use std::error;
use std::fmt::{Display, Formatter, Result as FmtResult};
use std::num::ParseIntError;

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    InvalidId { line: usize, cause: ParseIntError },
    TooFewDistinctIds { found: usize },
    TiedForThirdPlace { count: usize },
    ProductOverflow,
}

impl Display for Error {
    fn fmt(&self, f: &mut Formatter<'_>) -> FmtResult {
        match self {
            Self::InvalidId { line, cause } => {
                write!(f, "line {line} is not a container ID: {cause}")
            }
            Self::TooFewDistinctIds { found } => {
                write!(
                    f,
                    "the list has {found} distinct IDs, and the answer needs three"
                )
            }
            Self::TiedForThirdPlace { count } => {
                write!(
                    f,
                    "more than one ID is third most common, each with {count} containers"
                )
            }
            Self::ProductOverflow => {
                write!(f, "the product of the three IDs is too large for 64 bits")
            }
        }
    }
}

impl error::Error for Error {}

struct Tally {
    id: u64,
    count: usize,
}

pub fn product_of_three_most_common(input: &str) -> Result<u64, Error> {
    let ids = parse(input)?;
    let most_common = three_most_common(&ids)?;
    most_common
        .into_iter()
        .try_fold(1, u64::checked_mul)
        .ok_or(Error::ProductOverflow)
}

fn parse(input: &str) -> Result<Vec<u64>, Error> {
    (1..)
        .zip(input.lines())
        .map(|(line, text)| (line, text.trim()))
        .filter(|(_, text)| !text.is_empty())
        .map(|(line, text)| {
            text.parse()
                .map_err(|cause| Error::InvalidId { line, cause })
        })
        .collect()
}

fn three_most_common(ids: &[u64]) -> Result<[u64; 3], Error> {
    let ranked = rank_by_count(ids);
    let [first, second, third, rest @ ..] = ranked.as_slice() else {
        return Err(Error::TooFewDistinctIds {
            found: ranked.len(),
        });
    };
    if rest
        .first()
        .is_some_and(|fourth| fourth.count == third.count)
    {
        return Err(Error::TiedForThirdPlace { count: third.count });
    }
    Ok([first.id, second.id, third.id])
}

fn rank_by_count(ids: &[u64]) -> Vec<Tally> {
    let mut sorted_ids = ids.to_vec();
    sorted_ids.sort_unstable();
    let mut tallies: Vec<Tally> = sorted_ids
        .chunk_by(|left, right| left == right)
        .filter_map(|run| {
            run.first().map(|&id| Tally {
                id,
                count: run.len(),
            })
        })
        .collect();
    tallies.sort_unstable_by_key(|tally| (Reverse(tally.count), tally.id));
    tallies
}

#[cfg(test)]
mod tests {
    use super::{Error, parse, product_of_three_most_common, three_most_common};

    const EXAMPLE: &str = include_str!("../fixtures/example.txt");

    #[test]
    fn example_product_is_186276() {
        assert_eq!(
            product_of_three_most_common(EXAMPLE),
            Ok(186_276),
            "the puzzle gives 186276 for its example list"
        );
    }

    #[test]
    fn example_ranks_57_then_43_then_76() {
        assert_eq!(
            parse(EXAMPLE).and_then(|ids| three_most_common(&ids)),
            Ok([57, 43, 76]),
            "the example has six 57s, five 43s, and four 76s"
        );
    }

    #[test]
    fn blank_lines_and_line_endings_do_not_change_the_ids() {
        assert_eq!(
            parse("57\r\n\r\n  43\n76  \n\n"),
            Ok(vec![57, 43, 76]),
            "parse must skip blank lines and trim each line"
        );
    }

    #[test]
    fn a_line_that_is_not_a_number_reports_its_line_number() {
        assert!(
            matches!(
                product_of_three_most_common("57\n\ncrate\n43\n"),
                Err(Error::InvalidId { line: 3, .. })
            ),
            "the third line is not a number"
        );
    }

    #[test]
    fn a_tie_inside_the_top_three_still_has_one_answer() {
        assert_eq!(
            product_of_three_most_common("2\n2\n3\n3\n5\n5\n7\n"),
            Ok(30),
            "2, 3, and 5 are the three most common IDs in each order"
        );
    }

    #[test]
    fn a_tie_for_third_place_is_an_error() {
        assert_eq!(
            product_of_three_most_common("2\n2\n3\n3\n5\n7\n"),
            Err(Error::TiedForThirdPlace { count: 1 }),
            "5 and 7 each have one container, so the third ID is ambiguous"
        );
    }

    #[test]
    fn fewer_than_three_distinct_ids_is_an_error() {
        assert_eq!(
            product_of_three_most_common("2\n2\n3\n"),
            Err(Error::TooFewDistinctIds { found: 2 }),
            "the list has only the IDs 2 and 3"
        );
    }

    #[test]
    fn an_empty_list_is_an_error() {
        assert_eq!(
            product_of_three_most_common(""),
            Err(Error::TooFewDistinctIds { found: 0 }),
            "an empty list has no IDs"
        );
    }

    #[test]
    fn a_product_past_64_bits_is_an_error() {
        assert_eq!(
            product_of_three_most_common("4294967296\n4294967297\n4294967298\n"),
            Err(Error::ProductOverflow),
            "three IDs above 2^32 have a product above 2^64"
        );
    }
}
