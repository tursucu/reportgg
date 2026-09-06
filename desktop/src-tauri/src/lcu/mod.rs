//! League Client Update (LCU) katmanı.
//!
//! Katman platformdan ve istemcinin varlığından bağımsız derlenir: keşif
//! (`lockfile`), taşıma (`client`), model (`models`), yazım (`apply`) ve olay
//! akışı (`events`) ayrı ayrı test edilebilir.

pub mod apply;
pub mod client;
pub mod events;
pub mod lockfile;
pub mod models;

pub use client::{LcuClient, LcuError};
pub use lockfile::{LcuCredentials, LcuCredentialsView};
