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
                    "more than one ID with a count of {count} can take third place"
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

pub fn parse(input: &str) -> Result<Vec<u64>, Error> {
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

pub fn product_of_three_most_common(ids: &[u64]) -> Result<u64, Error> {
    product(first_three_by(ids, |tally| Reverse(tally.count))?)
}

pub fn product_of_three_least_common(ids: &[u64]) -> Result<u64, Error> {
    product(first_three_by(ids, |tally| tally.count)?)
}

fn product(ids: [u64; 3]) -> Result<u64, Error> {
    ids.into_iter()
        .try_fold(1, u64::checked_mul)
        .ok_or(Error::ProductOverflow)
}

fn first_three_by<Rank: Ord>(
    ids: &[u64],
    rank: impl Fn(&Tally) -> Rank,
) -> Result<[u64; 3], Error> {
    let mut tallies = count_containers(ids);
    tallies.sort_unstable_by_key(|tally| (rank(tally), tally.id));
    let [first, second, third, rest @ ..] = tallies.as_slice() else {
        return Err(Error::TooFewDistinctIds {
            found: tallies.len(),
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

fn count_containers(ids: &[u64]) -> Vec<Tally> {
    let mut sorted_ids = ids.to_vec();
    sorted_ids.sort_unstable();
    sorted_ids
        .chunk_by(|left, right| left == right)
        .filter_map(|run| {
            run.first().map(|&id| Tally {
                id,
                count: run.len(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::cmp::Reverse;

    use super::{
        Error, first_three_by, parse, product_of_three_least_common, product_of_three_most_common,
    };

    const EXAMPLE: &str = include_str!("../fixtures/example.txt");

    #[test]
    fn example_product_of_three_most_common_is_186276() {
        assert_eq!(
            parse(EXAMPLE).and_then(|ids| product_of_three_most_common(&ids)),
            Ok(186_276),
            "part one of the puzzle gives 186276 for its example list"
        );
    }

    #[test]
    fn example_product_of_three_least_common_is_193050() {
        assert_eq!(
            parse(EXAMPLE).and_then(|ids| product_of_three_least_common(&ids)),
            Ok(193_050),
            "part two of the puzzle gives 193050 for its example list"
        );
    }

    #[test]
    fn example_most_common_are_57_then_43_then_76() {
        assert_eq!(
            parse(EXAMPLE).and_then(|ids| first_three_by(&ids, |tally| Reverse(tally.count))),
            Ok([57, 43, 76]),
            "the example has six 57s, five 43s, and four 76s"
        );
    }

    #[test]
    fn example_least_common_are_55_then_45_then_78() {
        assert_eq!(
            parse(EXAMPLE).and_then(|ids| first_three_by(&ids, |tally| tally.count)),
            Ok([55, 45, 78]),
            "the example has one 55, two 45s, and three 78s"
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
                parse("57\n\ncrate\n43\n"),
                Err(Error::InvalidId { line: 3, .. })
            ),
            "the third line is not a number"
        );
    }

    #[test]
    fn a_tie_inside_the_three_most_common_still_has_one_answer() {
        assert_eq!(
            product_of_three_most_common(&[2, 2, 3, 3, 5, 5, 7]),
            Ok(30),
            "2, 3, and 5 are the three most common IDs in each order"
        );
    }

    #[test]
    fn a_tie_inside_the_three_least_common_still_has_one_answer() {
        assert_eq!(
            product_of_three_least_common(&[2, 3, 5, 7, 7]),
            Ok(30),
            "2, 3, and 5 are the three least common IDs in each order"
        );
    }

    #[test]
    fn a_tie_for_third_most_common_is_an_error() {
        assert_eq!(
            product_of_three_most_common(&[2, 2, 3, 3, 5, 7]),
            Err(Error::TiedForThirdPlace { count: 1 }),
            "5 and 7 each have one container, so the third ID is ambiguous"
        );
    }

    #[test]
    fn a_tie_for_third_least_common_is_an_error() {
        assert_eq!(
            product_of_three_least_common(&[2, 3, 5, 5, 7, 7]),
            Err(Error::TiedForThirdPlace { count: 2 }),
            "5 and 7 each have two containers, so the third ID is ambiguous"
        );
    }

    #[test]
    fn three_distinct_ids_give_the_same_product_for_most_and_least_common() {
        let ids = [2, 3, 3, 5, 5, 5];
        assert_eq!(
            product_of_three_most_common(&ids),
            Ok(30),
            "the most common three are all the IDs in the list"
        );
        assert_eq!(
            product_of_three_least_common(&ids),
            Ok(30),
            "the least common three are all the IDs in the list"
        );
    }

    #[test]
    fn fewer_than_three_distinct_ids_is_an_error() {
        let ids = [2, 2, 3];
        assert_eq!(
            product_of_three_most_common(&ids),
            Err(Error::TooFewDistinctIds { found: 2 }),
            "the list has only the IDs 2 and 3"
        );
        assert_eq!(
            product_of_three_least_common(&ids),
            Err(Error::TooFewDistinctIds { found: 2 }),
            "the list has only the IDs 2 and 3"
        );
    }

    #[test]
    fn an_empty_list_is_an_error() {
        assert_eq!(
            parse("").and_then(|ids| product_of_three_most_common(&ids)),
            Err(Error::TooFewDistinctIds { found: 0 }),
            "an empty list has no IDs"
        );
    }

    #[test]
    fn a_product_past_64_bits_is_an_error() {
        assert_eq!(
            product_of_three_least_common(&[4_294_967_296, 4_294_967_297, 4_294_967_298]),
            Err(Error::ProductOverflow),
            "three IDs above 2^32 have a product above 2^64"
        );
    }
}
