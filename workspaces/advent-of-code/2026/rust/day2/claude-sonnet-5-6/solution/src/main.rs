use std::fs;
use std::iter;

const COLOR_CYCLE: [char; 6] = ['r', 'o', 'y', 'g', 'b', 'v'];
const START_COLOR: char = 'r';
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

fn total_distance(program: &str) -> Result<usize, UnknownColor> {
    let places = iter::once(START_COLOR)
        .chain(program.trim().chars())
        .map(|letter| {
            COLOR_CYCLE
                .iter()
                .position(|&color| color == letter)
                .ok_or(UnknownColor(letter))
        })
        .collect::<Result<Vec<_>, _>>()?;

    Ok(places
        .array_windows()
        .map(|&[from_place, to_place]| distance_between(from_place, to_place))
        .sum())
}

fn main() -> Result<(), String> {
    let program = fs::read_to_string(INPUT_PATH)
        .map_err(|error| format!("cannot read {INPUT_PATH}: {error}"))?;
    let total = total_distance(&program)
        .map_err(|UnknownColor(letter)| format!("{letter:?} is not a waypoint color"))?;
    println!("{total}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{UnknownColor, total_distance};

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
            assert_eq!(total_distance(program), Ok(expected), "program {program}");
        }
    }

    #[test]
    fn ignores_the_newline_that_ends_an_input_file() {
        assert_eq!(total_distance("ob\n"), Ok(4), "trailing newline");
    }

    #[test]
    fn reports_a_letter_that_is_not_a_color() {
        assert_eq!(
            total_distance("ox"),
            Err(UnknownColor('x')),
            "unknown letter"
        );
    }
}
