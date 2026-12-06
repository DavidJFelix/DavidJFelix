use std::fs;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day10.txt");

fn part_one(_input: &str) -> Result<u64, String> {
    Err(String::from("part one is not solved yet"))
}

fn part_two(_input: &str) -> Result<u64, String> {
    Err(String::from("part two is not solved yet"))
}

fn main() -> Result<(), String> {
    let input = fs::read_to_string(INPUT_PATH)
        .map_err(|error| format!("save the puzzle input to 2026/inputs/day10.txt: {error}"))?;
    println!("{}", part_one(&input)?);
    println!("{}", part_two(&input)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{part_one, part_two};

    const EXAMPLE: &str = "";

    #[test]
    #[ignore = "paste the puzzle example into EXAMPLE and set the expected answer"]
    fn part_one_solves_the_example() {
        assert_eq!(part_one(EXAMPLE), Ok(0));
    }

    #[test]
    #[ignore = "paste the puzzle example into EXAMPLE and set the expected answer"]
    fn part_two_solves_the_example() {
        assert_eq!(part_two(EXAMPLE), Ok(0));
    }
}
