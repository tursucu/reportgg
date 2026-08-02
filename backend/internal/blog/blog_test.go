package blog

import "testing"

func TestNormalizeSlug(t *testing.T) {
	cases := []struct{ in, want string }{
		{"Locke Rehberi", "locke-rehberi"},
		{"  Şampiyon Güncellemesi  ", "sampiyon-guncellemesi"},
		{"16.15 yama notları", "1615-yama-notlari"},
		{"already-fine", "already-fine"},
		{"Çoklu   boşluk__ve/slash", "coklu-bosluk-ve-slash"},
		{"---", ""},
		{"", ""},
		{"ĞÜŞİÖÇ", "gusioc"},
	}
	for _, c := range cases {
		if got := NormalizeSlug(c.in); got != c.want {
			t.Errorf("NormalizeSlug(%q) = %q, istenen %q", c.in, got, c.want)
		}
	}
}
