      *================================================================*
      * PAYREC   - MONTHLY PAYSLIP RECORD                              *
      *            WRITTEN BY PAYROLL, READ BY PAYRPT                  *
      *================================================================*
       01  PAY-REC.
           05  PAY-EMP-ID          PIC X(6).
           05  PAY-DEPT            PIC X(4).
           05  PAY-GROSS-MON       PIC 9(7)V99.
           05  PAY-GROSS-ANN       PIC 9(9)V99.
           05  PAY-TAXABLE-ANN     PIC 9(9)V99.
           05  PAY-TAX-ANN         PIC 9(9)V99.
           05  PAY-CESS-ANN        PIC 9(7)V99.
           05  PAY-TDS-MON         PIC 9(7)V99.
           05  PAY-NET-MON         PIC 9(7)V99.
