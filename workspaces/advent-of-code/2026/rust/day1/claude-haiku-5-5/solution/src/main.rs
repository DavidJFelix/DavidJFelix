use std::{
    cmp::Reverse,
    collections::BTreeMap,
    env,
    error::Error,
    fmt::{self, Formatter},
    fs,
    num::ParseIntError,
};

const COMMON_IDS_TO_MULTIPLY: usize = 3;

#[derive(Debug, PartialEq, Eq)]
enum PuzzleError {
    InvalidId {
        line_number: usize,
        cause: ParseIntError,
    },
    TooFewDistinctIds {
        found: usize,
        needed: usize,
    },
    Overflow,
}

impl fmt::Display for PuzzleError {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidId { line_number, cause } => {
                write!(f, "line {line_number} is not an ID: {cause}")
            }
            Self::TooFewDistinctIds { found, needed } => {
                write!(f, "found {found} distinct IDs, need {needed}")
            }
            Self::Overflow => write!(f, "the product overflows u64"),
        }
    }
}

impl Error for PuzzleError {}

fn parse_ids(input: &str) -> Result<Vec<u64>, PuzzleError> {
    input
        .lines()
        .enumerate()
        .map(|(index, line)| (index.saturating_add(1), line.trim()))
        .filter(|(_, line)| !line.is_empty())
        .map(|(line_number, line)| {
            line.parse::<u64>()
                .map_err(|cause| PuzzleError::InvalidId { line_number, cause })
        })
        .collect()
}

fn count_ids(ids: &[u64]) -> BTreeMap<u64, usize> {
    ids.iter().copied().fold(BTreeMap::new(), |mut tally, id| {
        tally
            .entry(id)
            .and_modify(|seen| *seen = seen.saturating_add(1))
            .or_insert(1);
        tally
    })
}

// Ranks by count, most frequent first. Equal counts fall back to the smaller ID.
fn most_common(ids: &[u64], how_many: usize) -> Vec<u64> {
    let mut ranked: Vec<(u64, usize)> = count_ids(ids).into_iter().collect();
    ranked.sort_by_key(|(id, count)| (Reverse(*count), *id));
    ranked
        .into_iter()
        .take(how_many)
        .map(|(id, _)| id)
        .collect()
}

fn product_of_most_common(ids: &[u64], how_many: usize) -> Result<u64, PuzzleError> {
    let top = most_common(ids, how_many);
    if top.len() < how_many {
        return Err(PuzzleError::TooFewDistinctIds {
            found: count_ids(ids).len(),
            needed: how_many,
        });
    }
    top.into_iter()
        .try_fold(1_u64, u64::checked_mul)
        .ok_or(PuzzleError::Overflow)
}

fn main() -> Result<(), Box<dyn Error>> {
    let path = env::args()
        .nth(1)
        .ok_or("usage: claude-haiku-5-5-aoc2026-day1 <input-file>")?;
    let input = fs::read_to_string(path)?;
    let ids = parse_ids(&input)?;
    let product = product_of_most_common(&ids, COMMON_IDS_TO_MULTIPLY)?;
    println!("{product}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{COMMON_IDS_TO_MULTIPLY, PuzzleError, parse_ids, product_of_most_common};

    const EXAMPLE: &str = include_str!("../fixtures/example.txt");

    #[test]
    fn example_multiplies_the_three_most_common_ids() {
        let product =
            parse_ids(EXAMPLE).and_then(|ids| product_of_most_common(&ids, COMMON_IDS_TO_MULTIPLY));
        assert_eq!(product, Ok(186_276), "the example product");
    }

    #[test]
    fn parse_reports_the_line_number_of_a_bad_id() {
        let result = parse_ids("57\n\n5x\n");
        assert!(
            matches!(result, Err(PuzzleError::InvalidId { line_number: 3, .. })),
            "a bad ID on line 3 is reported with line 3"
        );
    }

    #[test]
    fn product_needs_as_many_distinct_ids_as_it_multiplies() {
        let ids = [57_u64, 57];
        assert_eq!(
            product_of_most_common(&ids, COMMON_IDS_TO_MULTIPLY),
            Err(PuzzleError::TooFewDistinctIds {
                found: 1,
                needed: 3,
            }),
            "two copies of one ID are one distinct ID"
        );
    }

    #[test]
    fn product_reports_overflow() {
        let ids = [4_294_967_296_u64, 4_294_967_297, 4_294_967_298];
        assert_eq!(
            product_of_most_common(&ids, COMMON_IDS_TO_MULTIPLY),
            Err(PuzzleError::Overflow),
            "three IDs near 2^32 do not fit in a u64 product"
        );
    }

    #[test]
    fn ties_go_to_the_smaller_id() {
        let ids = [9_u64, 4, 9, 4, 1, 2, 3];
        assert_eq!(
            product_of_most_common(&ids, COMMON_IDS_TO_MULTIPLY),
            Ok(36),
            "4 and 9 tie at two, so 4 ranks first; then 1 is the smallest single"
        );
    }
}
