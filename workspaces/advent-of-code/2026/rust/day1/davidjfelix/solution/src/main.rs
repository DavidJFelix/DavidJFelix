use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::fs;

use chumsky::IterParser;
use chumsky::Parser;
use chumsky::error::Rich;
use chumsky::extra;
use chumsky::text;
use eyre::{Result, WrapErr, eyre};

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day1.txt");
const MOST_COMMON_COUNT: usize = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
struct ContainerId(u64);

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

fn parse(input: &str) -> Result<Vec<ContainerId>> {
    container_ids_parser()
        .parse(input)
        .into_result()
        .map_err(|errors| {
            let messages: Vec<String> = errors.iter().map(ToString::to_string).collect();
            eyre!("parse container ids: {}", messages.join("; "))
        })
}

fn calc_most_common(count: usize, container_ids: &[ContainerId]) -> Vec<ContainerId> {
    container_ids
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
        .take(count)
        .map(|(_, Reverse(container_id))| container_id)
        .collect()
}

fn main() -> Result<()> {
    let input = fs::read_to_string(INPUT_PATH).wrap_err_with(|| format!("read {INPUT_PATH}"))?;
    let container_ids = parse(&input).wrap_err_with(|| format!("parse {INPUT_PATH}"))?;
    println!("{:?}", calc_most_common(MOST_COMMON_COUNT, &container_ids));
    Ok(())
}

#[cfg(test)]
mod tests {
    use test_case::test_case;

    use super::{ContainerId, calc_most_common, parse};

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
            parse(input).map_err(|error| error.to_string()),
            Ok(ids(expected)),
            "container ids of {input:?}"
        );
    }

    #[test_case("abc"; "letters")]
    #[test_case("1 x 2"; "letter between ids")]
    #[test_case("-1"; "negative number")]
    #[test_case("18446744073709551616"; "past u64 max")]
    fn parse_rejects(input: &str) {
        assert_eq!(parse(input).ok(), None, "{input:?} must not parse");
    }

    #[test_case(0, &[30, 10, 30], &[]; "count zero")]
    #[test_case(1, &[], &[]; "no ids")]
    #[test_case(1, &[30, 10, 30, 20, 30, 10], &[30]; "most common first")]
    #[test_case(2, &[30, 10, 30, 20, 30, 10], &[30, 10]; "top two")]
    #[test_case(9, &[30, 10, 30, 20, 30, 10], &[30, 10, 20]; "count past distinct ids")]
    #[test_case(3, &[5, 3, 4], &[3, 4, 5]; "ties go to the smaller id")]
    fn calc_most_common_ranks_by_times_seen(count: usize, input: &[u64], expected: &[u64]) {
        assert_eq!(
            calc_most_common(count, &ids(input)),
            ids(expected),
            "{count} most common of {input:?}"
        );
    }
}
