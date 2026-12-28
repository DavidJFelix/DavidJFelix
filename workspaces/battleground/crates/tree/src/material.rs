//! What a block is made of, and the vote that picks the material of a bigger block.

/// What a block is made of.
///
/// The order settles an even split of the vote: the later material wins.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Material {
    #[default]
    Air,
    Dirt,
    SmoothStone,
}

impl Material {
    /// How much the material blocks the view: 0, or a power of 2 up to 16.
    ///
    /// Eight votes of 16 are 128, so a total always fits a `u8`.
    #[must_use]
    pub const fn view_blocking(self) -> u8 {
        match self {
            Self::Air => 0,
            Self::Dirt | Self::SmoothStone => 16,
        }
    }
}

/// The material of a block that holds these 8 smaller blocks.
///
/// Each small block votes for its own material with the weight
/// [`Material::view_blocking`], and the highest total wins.
#[must_use]
pub fn vote(ballots: [Material; 8]) -> Material {
    let total = |candidate: Material| {
        ballots
            .iter()
            .filter(|&&ballot| ballot == candidate)
            .fold(0_u8, |sum, ballot| {
                sum.saturating_add(ballot.view_blocking())
            })
    };
    ballots
        .into_iter()
        .max_by_key(|&candidate| (total(candidate), candidate))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::Material::{Air, Dirt, SmoothStone};
    use super::{Material, vote};

    fn ballots(dirt: usize, stone: usize) -> [Material; 8] {
        std::array::from_fn(|index| {
            if index < dirt {
                Dirt
            } else if index < dirt.saturating_add(stone) {
                SmoothStone
            } else {
                Air
            }
        })
    }

    #[test]
    fn view_blocking_is_zero_or_a_power_of_two_up_to_16() {
        for material in [Air, Dirt, SmoothStone] {
            let weight = material.view_blocking();
            assert!(
                weight == 0 || (weight.is_power_of_two() && weight <= 16),
                "{material:?} has weight {weight}"
            );
        }
    }

    #[test]
    fn one_solid_block_beats_seven_of_air() {
        assert_eq!(vote(ballots(0, 0)), Air, "only air");
        assert_eq!(vote(ballots(1, 0)), Dirt, "1 dirt, 7 air");
        assert_eq!(vote(ballots(0, 1)), SmoothStone, "1 stone, 7 air");
    }

    #[test]
    fn the_solid_material_with_more_blocks_wins() {
        for (dirt, stone, winner) in [
            (8, 0, Dirt),
            (5, 3, Dirt),
            (3, 5, SmoothStone),
            (2, 1, Dirt),
            (1, 2, SmoothStone),
        ] {
            assert_eq!(
                vote(ballots(dirt, stone)),
                winner,
                "{dirt} dirt, {stone} stone"
            );
        }
    }

    #[test]
    fn stone_wins_an_even_split_with_dirt() {
        for each in 1..=4 {
            assert_eq!(vote(ballots(each, each)), SmoothStone, "{each} of each");
        }
    }

    #[test]
    fn the_order_of_the_blocks_does_not_change_the_vote() {
        let mut turned = ballots(3, 2);
        for turn in 0..8 {
            assert_eq!(vote(turned), Dirt, "turned {turn} times");
            turned.rotate_left(1);
        }
    }
}
