// Windows release derlemesinde ek konsol penceresini engeller — SİLME!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    reportgg_desktop_lib::run()
}
