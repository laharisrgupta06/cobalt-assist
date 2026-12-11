      *================================================================*
      * TAXSLAB  - INCOME TAX CONSTANTS (NEW REGIME, ILLUSTRATIVE)     *
      *            SLAB TABLE: LOWER LIMIT (RUPEES) AND RATE PER SLAB  *
      *            USED BY: TAXCALC, FORM16                            *
      *================================================================*
       01  TAX-SLAB-VALUES.
           05  FILLER              PIC 9(9)V99 VALUE 0.
           05  FILLER              PIC V9(4)   VALUE 0.
           05  FILLER              PIC 9(9)V99 VALUE 400000.
           05  FILLER              PIC V9(4)   VALUE .05.
           05  FILLER              PIC 9(9)V99 VALUE 800000.
           05  FILLER              PIC V9(4)   VALUE .10.
           05  FILLER              PIC 9(9)V99 VALUE 1200000.
           05  FILLER              PIC V9(4)   VALUE .15.
           05  FILLER              PIC 9(9)V99 VALUE 1600000.
           05  FILLER              PIC V9(4)   VALUE .20.
           05  FILLER              PIC 9(9)V99 VALUE 2000000.
           05  FILLER              PIC V9(4)   VALUE .25.
           05  FILLER              PIC 9(9)V99 VALUE 2400000.
           05  FILLER              PIC V9(4)   VALUE .30.
       01  TAX-SLAB-TABLE REDEFINES TAX-SLAB-VALUES.
           05  TAX-SLAB            OCCURS 7 TIMES
                                   INDEXED BY SLAB-IX.
               10  SLAB-LOWER      PIC 9(9)V99.
               10  SLAB-RATE       PIC V9(4).
       01  TAX-SLAB-COUNT          PIC 9(2)    VALUE 7.
       01  TAX-STD-DEDUCTION       PIC 9(7)V99 VALUE 75000.
       01  TAX-REBATE-LIMIT        PIC 9(9)V99 VALUE 1200000.
       01  TAX-CESS-RATE           PIC V99     VALUE .04.
