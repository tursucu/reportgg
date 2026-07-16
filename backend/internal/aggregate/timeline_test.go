package aggregate

import "testing"

func TestLaneZone(t *testing.T) {
	cases := []struct {
		x, y int
		want byte
	}{
		{500, 13000, 'T'},   // üst koridor (sol kenar)
		{7000, 14200, 'T'},  // üst koridor (üst kenar)
		{13000, 500, 'B'},   // alt koridor (alt kenar)
		{14200, 7000, 'B'},  // alt koridor (sağ kenar)
		{7400, 7400, 'M'},   // orta çapraz
		{4000, 11000, 'J'},  // üst-taraf orman
		{10500, 4200, 'J'},  // alt-taraf orman
	}
	for _, c := range cases {
		if got := laneZone(c.x, c.y); got != c.want {
			t.Errorf("laneZone(%d,%d) = %c, beklenen %c", c.x, c.y, got, c.want)
		}
	}
}
