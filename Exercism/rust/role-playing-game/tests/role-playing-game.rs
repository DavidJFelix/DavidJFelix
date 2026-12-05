use role_playing_game::Player;

#[test]
fn reviving_dead_player() {
    let dead_player = Player {
        health: 0,
        mana: Some(0),
        level: 34,
    };
    assert_eq!(
        dead_player.revive(),
        Some(Player {
            health: 100,
            mana: Some(100),
            level: 34,
        })
    );
}

#[test]
fn reviving_dead_level9_player() {
    let dead_player = Player {
        health: 0,
        mana: None,
        level: 9,
    };
    assert_eq!(
        dead_player.revive(),
        Some(Player {
            health: 100,
            mana: None,
            level: 9,
        })
    );
}

#[test]
fn reviving_dead_level10_player() {
    let dead_player = Player {
        health: 0,
        mana: Some(0),
        level: 10,
    };
    assert_eq!(
        dead_player.revive(),
        Some(Player {
            health: 100,
            mana: Some(100),
            level: 10,
        })
    );
}

#[test]
fn reviving_alive_player() {
    let alive_player = Player {
        health: 1,
        mana: None,
        level: 8,
    };
    assert_eq!(alive_player.revive(), None);
}

#[test]
fn cast_spell_with_enough_mana() {
    let mut accomplished_wizard = Player {
        health: 99,
        mana: Some(100),
        level: 100,
    };

    assert_eq!(accomplished_wizard.cast_spell(3), 6);
    assert_eq!(
        accomplished_wizard,
        Player {
            health: 99,
            mana: Some(97),
            level: 100,
        }
    );
}

#[test]
fn cast_spell_with_insufficient_health() {
    let mut no_health_wizard = Player {
        health: 1,
        mana: None,
        level: 1,
    };

    assert_eq!(no_health_wizard.cast_spell(5), 0);
    assert_eq!(
        no_health_wizard,
        Player {
            health: 0,
            mana: None,
            level: 1,
        }
    );
}

#[test]
fn cast_spell_with_insufficient_mana() {
    let mut no_mana_wizard = Player {
        health: 56,
        mana: Some(2),
        level: 22,
    };

    assert_eq!(no_mana_wizard.cast_spell(3), 0);
    assert_eq!(
        no_mana_wizard,
        Player {
            health: 56,
            mana: Some(2),
            level: 22,
        }
    );
}

#[test]
fn cast_spell_with_no_mana_pool() {
    let mut underleveled_player = Player {
        health: 87,
        mana: None,
        level: 6,
    };

    assert_eq!(underleveled_player.cast_spell(10), 0);
    assert_eq!(
        underleveled_player,
        Player {
            health: 77,
            mana: None,
            level: 6,
        }
    );
}

#[test]
fn cast_large_spell_with_no_mana_pool() {
    let mut underleveled_player = Player {
        health: 20,
        mana: None,
        level: 6,
    };

    assert_eq!(underleveled_player.cast_spell(30), 0);
    assert_eq!(
        underleveled_player,
        Player {
            health: 0,
            mana: None,
            level: 6,
        }
    );
}
