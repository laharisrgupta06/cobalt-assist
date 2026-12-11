      *================================================================*
      * EMPREC   - EMPLOYEE MASTER RECORD                              *
      *            MONTHLY SALARY COMPONENTS IN RUPEES (V99 = PAISE)   *
      *            USED BY: PAYROLL, FORM16                            *
      *================================================================*
       01  EMP-REC.
           05  EMP-ID              PIC X(6).
           05  EMP-NAME            PIC X(20).
           05  EMP-PAN             PIC X(10).
           05  EMP-DEPT            PIC X(4).
           05  EMP-SALARY.
               10  EMP-BASIC-MON   PIC 9(7)V99.
               10  EMP-HRA-MON     PIC 9(7)V99.
               10  EMP-SPL-MON     PIC 9(7)V99.
