use std::{error::Error, fs};

use itertools::Itertools;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../inputs/day6.txt");

// Returns how many characters it takes to complete the first run of `size` distinct characters.
fn marker_end(signal: &[char], size: usize) -> Option<usize> {
    signal
        .windows(size)
        .position(|window| window.iter().all_unique())
        .and_then(|start| start.checked_add(size))
}

fn main() -> Result<(), Box<dyn Error>> {
    let contents = fs::read_to_string(INPUT_PATH)?;
    let signal: Vec<char> = contents.chars().collect();

    let p1 = marker_end(&signal, 4).ok_or("no start-of-packet marker")?;
    println!("{p1:?}");

    let p2 = marker_end(&signal, 14).ok_or("no start-of-message marker")?;
    println!("{p2:?}");
    Ok(())
}
