mod color;
mod program;

use program::Program;
use std::error::Error;
use std::fs::read_to_string;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day2.txt");

fn main() -> Result<(), Box<dyn Error>> {
    let program: Program = read_to_string(INPUT_PATH)
        .map_err(|error| format!("cannot read {INPUT_PATH}: {error}"))?
        .parse()?;

    println!("Part one: {}", program.total_distance());
    println!(
        "Part two: {}",
        program.rearrange_furthest_first().total_distance()
    );

    Ok(())
}
