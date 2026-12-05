use std::{error::Error, fs, iter};

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/input.txt");

fn main() -> Result<(), Box<dyn Error>> {
    let input = fs::read_to_string(INPUT_PATH)?;
    let total_fuel_required = input
        .lines()
        .map(|line| line.parse().map(get_fuel_required))
        .sum::<Result<u64, _>>()?;
    println!("{total_fuel_required}");
    Ok(())
}

const fn calc_fuel_for_mass(mass: u64) -> u64 {
    (mass / 3).saturating_sub(2)
}

fn get_fuel_required(mass: u64) -> u64 {
    iter::successors(Some(calc_fuel_for_mass(mass)), |&fuel| {
        Some(calc_fuel_for_mass(fuel))
    })
    .take_while(|&fuel| fuel > 0)
    .sum()
}

#[cfg(test)]
mod tests {
    use super::{calc_fuel_for_mass, get_fuel_required};

    #[test]
    fn fuel_for_mass_matches_the_puzzle_examples() {
        assert_eq!(calc_fuel_for_mass(12), 2);
        assert_eq!(calc_fuel_for_mass(14), 2);
        assert_eq!(calc_fuel_for_mass(1969), 654);
        assert_eq!(calc_fuel_for_mass(100_756), 33583);
    }

    #[test]
    fn fuel_required_matches_the_puzzle_examples() {
        assert_eq!(get_fuel_required(14), 2);
        assert_eq!(get_fuel_required(1969), 966);
        assert_eq!(get_fuel_required(100_756), 50346);
    }
}
