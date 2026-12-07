use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::fs;

use chumsky::IterParser;
use chumsky::Parser;
use chumsky::error::Rich;
use chumsky::extra;
use chumsky::text;
use eyre::{Result, WrapErr};
use thiserror::Error;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day1.txt");
const MOST_COMMON_COUNT: usize = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
struct ContainerId(u64);

#[derive(Debug, Error, PartialEq, Eq)]
#[error("parse container ids: {messages}")]
struct ParseError {
    messages: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
enum MostCommonError {
    #[error("the top {count} is ambiguous: ids inside and outside it were each seen {times} times")]
    TiedAtCutoff { count: usize, times: usize },
    #[error("asked for the top {count}, but there are only {distinct} distinct ids")]
    TooFewDistinct { count: usize, distinct: usize },
}

#[derive(Debug, Error, PartialEq, Eq)]
#[error("the product of {container_ids:?} overflows u64")]
struct ProductOverflowError {
    container_ids: Vec<ContainerId>,
}

fn container_ids_parser<'src>()
-> impl Parser<'src, &'src str, Vec<ContainerId>, extra::Err<Rich<'src, char>>> {
    text::digits(10)
        .at_least(1)
        .to_slice()
        .try_map(|digits: &str, span| {
            digits
                .parse::<u64>()
                .map(ContainerId)
                .map_err(|error| Rich::custom(span, error.to_string()))
        })
        .padded()
        .repeated()
        .collect()
}

fn parse(input: &str) -> Result<Vec<ContainerId>, ParseError> {
    container_ids_parser()
        .parse(input)
        .into_result()
        .map_err(|errors| ParseError {
            messages: errors
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
                .join("; "),
        })
}

fn calc_most_common(
    count: usize,
    container_ids: &[ContainerId],
) -> Result<Vec<ContainerId>, MostCommonError> {
    let ranked: Vec<(ContainerId, usize)> = container_ids
        .iter()
        .fold(
            HashMap::new(),
            |mut seen: HashMap<ContainerId, usize>, container_id| {
                seen.entry(*container_id)
                    .and_modify(|times| *times = times.saturating_add(1))
                    .or_insert(1);
                seen
            },
        )
        .into_iter()
        .map(|(container_id, times)| (times, Reverse(container_id)))
        .collect::<BinaryHeap<_>>()
        .into_sorted_vec()
        .into_iter()
        .rev()
        .map(|(times, Reverse(container_id))| (container_id, times))
        .collect();
    if ranked.len() < count {
        return Err(MostCommonError::TooFewDistinct {
            count,
            distinct: ranked.len(),
        });
    }
    let tied_times = count
        .checked_sub(1)
        .and_then(|last_kept| ranked.get(last_kept))
        .zip(ranked.get(count))
        .filter(|((_, kept_times), (_, next_times))| kept_times == next_times)
        .map(|((_, kept_times), _)| *kept_times);
    if let Some(times) = tied_times {
        return Err(MostCommonError::TiedAtCutoff { count, times });
    }
    Ok(ranked
        .into_iter()
        .take(count)
        .map(|(container_id, _)| container_id)
        .collect())
}

fn multiply_ids(container_ids: &[ContainerId]) -> Result<u64, ProductOverflowError> {
    container_ids
        .iter()
        .try_fold(1_u64, |product, ContainerId(id)| product.checked_mul(*id))
        .ok_or_else(|| ProductOverflowError {
            container_ids: container_ids.to_vec(),
        })
}

fn main() -> Result<()> {
    let input = fs::read_to_string(INPUT_PATH).wrap_err_with(|| format!("read {INPUT_PATH}"))?;
    let container_ids = parse(&input).wrap_err_with(|| format!("parse {INPUT_PATH}"))?;
    let most_common = calc_most_common(MOST_COMMON_COUNT, &container_ids)?;
    println!("{}", multiply_ids(&most_common)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use test_case::test_case;

    use super::{
        ContainerId, MOST_COMMON_COUNT, MostCommonError, ProductOverflowError, calc_most_common,
        multiply_ids, parse,
    };

    const PLACEHOLDER: &str = include_str!("../fixtures/placeholder.txt");

    fn ids(values: &[u64]) -> Vec<ContainerId> {
        values.iter().copied().map(ContainerId).collect()
    }

    #[test_case("", &[]; "empty input")]
    #[test_case("42", &[42]; "one id")]
    #[test_case("007", &[7]; "leading zeros")]
    #[test_case("  1\t2 ", &[1, 2]; "inline whitespace")]
    #[test_case("1\n2\r\n3\n\n", &[1, 2, 3]; "newlines and blank lines")]
    #[test_case("18446744073709551615", &[u64::MAX]; "largest u64")]
    #[test_case(PLACEHOLDER, &[30, 10, 30, 20, 30, 10]; "placeholder fixture")]
    fn parse_reads_container_ids(input: &str, expected: &[u64]) {
        assert_eq!(
            parse(input),
            Ok(ids(expected)),
            "container ids of {input:?}"
        );
    }

    #[test_case("abc"; "letters")]
    #[test_case("1 x 2"; "letter between ids")]
    #[test_case("-1"; "negative number")]
    #[test_case("1.5"; "decimal")]
    #[test_case("18446744073709551616"; "past u64 max")]
    fn parse_rejects(input: &str) {
        assert_eq!(parse(input).ok(), None, "{input:?} must not parse");
    }

    #[test]
    fn parse_error_says_what_failed() {
        let message = parse("1 x").err().map(|error| error.to_string());
        assert_eq!(
            message
                .as_deref()
                .map(|text| text.starts_with("parse container ids: ")),
            Some(true),
            "{message:?} must say that container ids failed to parse"
        );
    }

    #[test_case(0, &[30, 10, 30], &[]; "count zero")]
    #[test_case(0, &[], &[]; "count zero and no ids")]
    #[test_case(1, &[30, 10, 30, 20, 30, 10], &[30]; "most common first")]
    #[test_case(2, &[30, 10, 30, 20, 30, 10], &[30, 10]; "top two")]
    #[test_case(3, &[30, 10, 30, 20, 30, 10], &[30, 10, 20]; "count equals distinct ids")]
    #[test_case(3, &[5, 3, 4], &[3, 4, 5]; "all tied ids fit in count")]
    #[test_case(3, &[1, 1, 1, 2, 2, 2, 3, 3, 4], &[1, 2, 3]; "tie inside the top three")]
    #[test_case(2, &[1, 1, 1, 2, 2, 2, 3, 3, 4], &[1, 2]; "tie fills the top two")]
    #[test_case(3, &[1, 1, 2, 2, 3, 3, 4], &[1, 2, 3]; "tie below the cutoff")]
    fn calc_most_common_ranks_by_times_seen(count: usize, input: &[u64], expected: &[u64]) {
        assert_eq!(
            calc_most_common(count, &ids(input)),
            Ok(ids(expected)),
            "{count} most common of {input:?}"
        );
    }

    #[test_case(1, &[1, 1, 1, 2, 2, 2, 3, 3, 4], 3; "two ids tie for the top one")]
    #[test_case(2, &[1, 1, 1, 2, 2, 2, 3, 3, 3, 4], 3; "three ids tie for the top two")]
    #[test_case(3, &[1, 1, 1, 2, 2, 3, 4, 5], 1; "tie across the third place")]
    #[test_case(1, &[5, 6], 1; "every id seen once")]
    fn calc_most_common_rejects_a_tie_at_the_cutoff(count: usize, input: &[u64], times: usize) {
        assert_eq!(
            calc_most_common(count, &ids(input)),
            Err(MostCommonError::TiedAtCutoff { count, times }),
            "{count} most common of {input:?}"
        );
    }

    #[test_case(1, &[], 0; "no ids")]
    #[test_case(4, &[30, 10, 30, 20, 30, 10], 3; "one more than distinct ids")]
    #[test_case(9, &[7, 7, 7], 1; "one id seen many times")]
    fn calc_most_common_rejects_too_few_distinct_ids(count: usize, input: &[u64], distinct: usize) {
        assert_eq!(
            calc_most_common(count, &ids(input)),
            Err(MostCommonError::TooFewDistinct { count, distinct }),
            "{count} most common of {input:?}"
        );
    }

    #[test]
    fn too_few_error_message_names_count_and_distinct() {
        assert_eq!(
            MostCommonError::TooFewDistinct {
                count: 3,
                distinct: 2
            }
            .to_string(),
            "asked for the top 3, but there are only 2 distinct ids",
            "too few distinct ids error message"
        );
    }

    #[test]
    fn tie_error_message_names_count_and_times() {
        assert_eq!(
            MostCommonError::TiedAtCutoff {
                count: 1,
                times: 10
            }
            .to_string(),
            "the top 1 is ambiguous: ids inside and outside it were each seen 10 times",
            "tie error message"
        );
    }

    #[test_case(&[], 1; "empty product is one")]
    #[test_case(&[7], 7; "one id")]
    #[test_case(&[30, 10, 20], 6000; "three ids")]
    #[test_case(&[5, 0, 9], 0; "zero id")]
    #[test_case(&[u64::MAX, 1], u64::MAX; "largest u64 times one")]
    #[test_case(&[4_294_967_296, 4_294_967_295], 18_446_744_069_414_584_320; "just under the limit")]
    fn multiply_ids_returns_the_product(input: &[u64], expected: u64) {
        assert_eq!(
            multiply_ids(&ids(input)),
            Ok(expected),
            "product of {input:?}"
        );
    }

    #[test_case(&[u64::MAX, 2]; "largest u64 times two")]
    #[test_case(&[4_294_967_296, 4_294_967_296]; "two to the power of 64")]
    #[test_case(&[4_294_967_296, 4_294_967_296, 0]; "overflow before a zero")]
    fn multiply_ids_rejects_overflow(input: &[u64]) {
        assert_eq!(
            multiply_ids(&ids(input)),
            Err(ProductOverflowError {
                container_ids: ids(input)
            }),
            "product of {input:?}"
        );
    }

    #[test]
    fn overflow_error_message_names_the_ids() {
        assert_eq!(
            ProductOverflowError {
                container_ids: ids(&[2, 3])
            }
            .to_string(),
            "the product of [ContainerId(2), ContainerId(3)] overflows u64",
            "overflow error message"
        );
    }

    #[test]
    fn part_one_on_the_placeholder_fixture() {
        let product = parse(PLACEHOLDER)
            .map_err(|error| error.to_string())
            .and_then(|container_ids| {
                calc_most_common(MOST_COMMON_COUNT, &container_ids)
                    .map_err(|error| error.to_string())
            })
            .and_then(|most_common| multiply_ids(&most_common).map_err(|error| error.to_string()));
        assert_eq!(
            product,
            Ok(6000),
            "30 * 10 * 20 from the placeholder fixture"
        );
    }
}
