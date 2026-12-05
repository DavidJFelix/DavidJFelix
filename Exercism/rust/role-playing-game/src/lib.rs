#[derive(Debug, PartialEq, Eq)]
pub struct Player {
    pub health: u32,
    pub mana: Option<u32>,
    pub level: u32,
}

impl Player {
    #[must_use]
    pub const fn revive(&self) -> Option<Self> {
        match (self.health, self.level) {
            (0, 0..=9) => Some(Self {
                health: 100,
                mana: None,
                level: self.level,
            }),
            (0, _) => Some(Self {
                health: 100,
                mana: Some(100),
                level: self.level,
            }),
            _ => None,
        }
    }

    pub const fn cast_spell(&mut self, mana_cost: u32) -> u32 {
        match self.level {
            0..=9 => {
                self.health = self.health.saturating_sub(mana_cost);
                0
            }
            _ => match self.mana {
                Some(mana) => match mana.checked_sub(mana_cost) {
                    Some(remaining_mana) => {
                        self.mana = Some(remaining_mana);
                        mana_cost.saturating_mul(2)
                    }
                    None => 0,
                },
                None => 0,
            },
        }
    }
}
