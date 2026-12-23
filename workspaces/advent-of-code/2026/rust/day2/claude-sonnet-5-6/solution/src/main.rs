use std::{array, fs, iter};

const COLOR_CYCLE: [char; 6] = ['r', 'o', 'y', 'g', 'b', 'v'];
const RED_PLACE: usize = 0;
const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day2.txt");

#[derive(Debug, PartialEq, Eq)]
struct UnknownColor(char);

const fn distance_between(from_place: usize, to_place: usize) -> usize {
    // Strictly greater: a repeat of the current color is a full lap, not a distance of 0.
    if to_place > from_place {
        to_place.saturating_sub(from_place)
    } else {
        to_place
            .saturating_add(COLOR_CYCLE.len())
            .saturating_sub(from_place)
    }
}

fn parse_places(program: &str) -> Result<Vec<usize>, UnknownColor> {
    program
        .trim()
        .chars()
        .map(|letter| {
            COLOR_CYCLE
                .iter()
                .position(|&color| color == letter)
                .ok_or(UnknownColor(letter))
        })
        .collect()
}

fn program_distance(places: &[usize]) -> usize {
    iter::once(&RED_PLACE)
        .chain(places)
        .zip(places)
        .map(|(&from_place, &to_place)| distance_between(from_place, to_place))
        .sum()
}

fn rearranged_distance(places: &[usize]) -> usize {
    let mut remaining: [usize; COLOR_CYCLE.len()] =
        array::from_fn(|wanted| places.iter().filter(|&&place| place == wanted).count());
    let mut from_place = RED_PLACE;

    iter::from_fn(|| {
        let (distance, to_place, count) = remaining
            .iter_mut()
            .enumerate()
            .filter(|(_, count)| **count > 0)
            .map(|(to_place, count)| (distance_between(from_place, to_place), to_place, count))
            .max_by_key(|candidate| candidate.0)?;
        *count = count.saturating_sub(1);
        from_place = to_place;
        Some(distance)
    })
    .sum()
}

fn main() -> Result<(), String> {
    let program = fs::read_to_string(INPUT_PATH)
        .map_err(|error| format!("cannot read {INPUT_PATH}: {error}"))?;
    let places = parse_places(&program)
        .map_err(|UnknownColor(letter)| format!("{letter:?} is not a waypoint color"))?;
    println!("part one: {}", program_distance(&places));
    println!("part two: {}", rearranged_distance(&places));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{UnknownColor, parse_places, program_distance, rearranged_distance};

    #[test]
    fn walks_the_example_programs() {
        // cSpell:disable
        let examples = [
            ("obbvb", 16),
            ("roygbv", 11),
            ("vbgyor", 30),
            ("vvvvvv", 35),
        ];
        // cSpell:enable
        for (program, expected) in examples {
            let distance = parse_places(program).map(|places| program_distance(&places));
            assert_eq!(distance, Ok(expected), "program {program}");
        }
    }

    #[test]
    fn rearranges_the_example_programs_to_go_furthest() {
        // cSpell:disable
        let examples = [
            ("rybryb", 32),
            ("vrvbvg", 33),
            ("groovyyoyo", 55),
            ("roygbvroygbvroygbv", 103),
        ];
        // cSpell:enable
        for (program, expected) in examples {
            let distance = parse_places(program).map(|places| rearranged_distance(&places));
            assert_eq!(distance, Ok(expected), "program {program}");
        }
    }

    #[test]
    fn ignores_the_newline_that_ends_an_input_file() {
        assert_eq!(parse_places("ob\n"), Ok(vec![1, 4]), "trailing newline");
    }

    #[test]
    fn reports_a_letter_that_is_not_a_color() {
        assert_eq!(parse_places("ox"), Err(UnknownColor('x')), "unknown letter");
    }
}
