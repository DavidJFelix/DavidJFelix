use std::fs;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day12.txt");

fn part_one(_input: &str) -> u64 {
    todo!()
}

fn part_two(_input: &str) -> u64 {
    todo!()
}

fn main() {
    let input =
        fs::read_to_string(INPUT_PATH).expect("save the puzzle input to 2026/inputs/day12.txt");
    println!("{}", part_one(&input));
    println!("{}", part_two(&input));
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXAMPLE: &str = "";

    #[test]
    #[ignore = "paste the puzzle example into EXAMPLE and set the expected answer"]
    fn part_one_solves_the_example() {
        assert_eq!(part_one(EXAMPLE), 0);
    }

    #[test]
    #[ignore = "paste the puzzle example into EXAMPLE and set the expected answer"]
    fn part_two_solves_the_example() {
        assert_eq!(part_two(EXAMPLE), 0);
    }
}
